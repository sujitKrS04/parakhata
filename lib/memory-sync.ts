/**
 * Memory-event synchronisation between Turso and Geniffy (Phase 3).
 * All Geniffy calls go through lib/memory.ts. Refresh paths never block on
 * learning: they read the Geniffy source status once and update Turso.
 * Processing paths (after a confirm, or on retry) may wait with a bound.
 */
import { after } from "next/server";
import { getDb, query } from "./db";
import { balanceFor } from "./calculations";
import {
  correct,
  findMemory,
  findMemoryBySource,
  remember,
  sourceStatus,
  waitForSource,
  type MemorySourceStatus,
} from "./memory";
import type { MemoryEvent, MemoryEventStatus } from "./types";

export interface MemoryEventRow {
  id: string;
  shop_id: string;
  customer_id: string;
  order_id: string | null;
  status: string;
  geniffy_source_id: string | null;
  geniffy_memory_id: number | null;
  attempts: number;
  last_error: string | null;
  request_id: string | null;
  created_at: string;
  updated_at: string;
}

export const COLUMNS =
  "id, shop_id, customer_id, order_id, status, geniffy_source_id, geniffy_memory_id, attempts, last_error, request_id, created_at, updated_at";

export function toMemoryEvent(row: MemoryEventRow): MemoryEvent {
  return {
    id: row.id,
    customerId: row.customer_id,
    orderId: row.order_id,
    status: row.status as MemoryEventStatus,
    sourceId: row.geniffy_source_id,
    memoryId: row.geniffy_memory_id === null ? null : Number(row.geniffy_memory_id),
    attempts: Number(row.attempts),
    lastError: row.last_error,
    requestId: row.request_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function getMemoryEventRow(
  shopId: string,
  eventId: string,
): Promise<MemoryEventRow | null> {
  const rows = await query<MemoryEventRow>(
    `SELECT ${COLUMNS} FROM memory_events WHERE shop_id = ? AND id = ? LIMIT 1`,
    [shopId, eventId],
  );
  return rows[0] ?? null;
}

function isSnapshotId(id: string): boolean {
  return id.endsWith("_snapshot");
}

function isPaymentId(id: string): boolean {
  return id.endsWith("_payment");
}

function isPromiseId(id: string): boolean {
  return id.endsWith("_promise");
}

/**
 * Run work after the response where the runtime supports it (Next.js after());
 * outside a request context (scripts, direct handler calls in tests) run it
 * straight away instead of dropping it.
 */
export function scheduleAfter(fn: () => Promise<void>): void {
  try {
    after(fn);
  } catch {
    void fn().catch((err: unknown) => {
      console.error(
        `[memory-sync] scheduled task failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }
}

function todayLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function rs(paise: number): string {
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(paise);
  return abs % 100 === 0 ? `${sign}${abs / 100}` : `${sign}${(abs / 100).toFixed(2)}`;
}

function formatItemQuantity(quantity: number, unit: string): string {
  const match = unit.trim().match(/^([\d.]+)\s*(.+)$/);
  if (!match) return `${quantity} x ${unit}`;
  const total = quantity * Number(match[1]);
  const totalText = Number.isInteger(total)
    ? String(total)
    : total.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
  return `${totalText} ${match[2]}`;
}

function requestIdOf(err: unknown): string | null {
  const rid = (err as { requestId?: unknown } | null)?.requestId;
  return typeof rid === "string" && rid.length > 0 ? rid : null;
}

async function updateRow(
  eventId: string,
  fields: Partial<{
    status: string;
    geniffy_source_id: string | null;
    geniffy_memory_id: number | null;
    attempts: number;
    last_error: string | null;
    request_id: string | null;
  }>,
): Promise<void> {
  const entries = Object.entries(fields).filter(([, v]) => v !== undefined);
  if (entries.length === 0) return;
  const sets = entries.map(([k]) => `${k} = ?`).join(", ");
  await getDb().execute({
    sql: `UPDATE memory_events SET ${sets}, updated_at = ? WHERE id = ?`,
    args: [
      ...entries.map(([, v]) => v as string | number | null),
      new Date().toISOString(),
      eventId,
    ],
  });
}

async function markFailed(eventId: string, message: string, requestId: string | null): Promise<void> {
  await updateRow(eventId, { status: "failed", last_error: message, request_id: requestId });
}

async function customerName(shopId: string, customerId: string): Promise<string> {
  const rows = await query<{ name: string }>(
    "SELECT name FROM customers WHERE shop_id = ? AND id = ? LIMIT 1",
    [shopId, customerId],
  );
  return rows[0]?.name ?? customerId;
}

async function snapshotText(shopId: string, customerId: string): Promise<string> {
  const name = await customerName(shopId, customerId);
  const due = (await balanceFor(shopId, customerId)).duePaise;
  return `As of ${todayLocal()}, customer ${name} (${customerId}) owes Rs ${rs(due)}.`;
}

/**
 * Find a snapshot row's learned memory id (source-matched where possible).
 * Learned facts can lag the source-status flip by seconds to minutes, so
 * processing paths pass attempts > 1 to retry the by-source lookup.
 */
async function fillSnapshotMemoryId(
  shopId: string,
  row: MemoryEventRow,
  attempts = 1,
): Promise<number | null> {
  if (row.geniffy_memory_id !== null) return Number(row.geniffy_memory_id);
  if (!row.geniffy_source_id) return null;
  for (let attempt = 0; attempt < Math.max(1, attempts); attempt += 1) {
    const bySource = await findMemoryBySource(
      shopId,
      row.customer_id,
      row.geniffy_source_id,
      "Rs ",
    ).catch(() => null);
    if (bySource) return bySource.memoryId;
    if (attempt < attempts - 1) {
      await new Promise((r) => setTimeout(r, 10_000));
    }
  }
  const due = (await balanceFor(shopId, row.customer_id)).duePaise;
  const dueText = rs(due);
  const date = row.created_at.slice(0, 10);
  const queries = [
    `owed Rs ${dueText} as of ${date}`,
    `owes Rs ${dueText} as of ${date}`,
    `${row.customer_id} owes Rs ${dueText}`,
  ];
  for (const q of queries) {
    const found = await findMemory(shopId, row.customer_id, q).catch(() => null);
    if (found && found.sourceId === row.geniffy_source_id) return found.memoryId;
  }
  return null;
}

async function resolveOldSnapshotMemoryId(
  shopId: string,
  excludeEventId: string,
  customerId: string,
): Promise<number | null> {
  const rows = await query<MemoryEventRow>(
    `SELECT ${COLUMNS} FROM memory_events WHERE shop_id = ? AND customer_id = ? ORDER BY created_at DESC`,
    [shopId, customerId],
  );
  const snapshots = rows.filter((r) => r.id !== excludeEventId && isSnapshotId(r.id));
  const readyFirst = [
    ...snapshots.filter((r) => r.status === "ready"),
    ...snapshots.filter((r) => r.status !== "ready"),
  ];
  for (const cand of readyFirst) {
    if (cand.geniffy_memory_id !== null) return Number(cand.geniffy_memory_id);
    if (cand.geniffy_source_id) {
      const status = await sourceStatus(shopId, customerId, cand.geniffy_source_id).catch(
        () => null as MemorySourceStatus | null,
      );
      if (status === "learned") {
        const memoryId = await fillSnapshotMemoryId(shopId, cand).catch(() => null);
        if (memoryId !== null) {
          await updateRow(cand.id, { geniffy_memory_id: memoryId, status: "ready" }).catch(
            () => undefined,
          );
          return memoryId;
        }
      }
    }
  }
  return null;
}

async function hasAnySnapshot(shopId: string, customerId: string, excludeEventId: string): Promise<boolean> {
  const rows = await query<{ id: string }>(
    "SELECT id FROM memory_events WHERE shop_id = ? AND customer_id = ?",
    [shopId, customerId],
  );
  return rows.some((r) => r.id !== excludeEventId && isSnapshotId(r.id));
}

/**
 * Drive one snapshot row: if its correction source exists, check/wait for it;
 * if queued (no source yet), correct() the previous snapshot — or remember()
 * the first snapshot when none exists. waitMs=0 means send but do not wait.
 */
async function completeSnapshot(
  shopId: string,
  row: MemoryEventRow,
  waitMs: number,
): Promise<MemoryEventRow> {
  const customerId = row.customer_id;

  if (row.geniffy_source_id) {
    const status = await sourceStatus(shopId, customerId, row.geniffy_source_id);
    if (status === "learned") {
      const memoryId = await fillSnapshotMemoryId(shopId, row, waitMs > 0 ? 6 : 1).catch(() => null);
      await updateRow(row.id, { status: "ready", geniffy_memory_id: memoryId });
      return (await getMemoryEventRow(shopId, row.id)) ?? row;
    }
    if (status === "failed") {
      // Previous correction source failed at Geniffy: fall through and send again.
    } else {
      if (waitMs <= 0) {
        await updateRow(row.id, { status: "syncing" });
        return (await getMemoryEventRow(shopId, row.id)) ?? row;
      }
      const waited = await waitForSource(shopId, customerId, row.geniffy_source_id, {
        timeoutMs: waitMs,
      });
      if (waited === "learned") {
        const memoryId = await fillSnapshotMemoryId(shopId, row, 6).catch(() => null);
        await updateRow(row.id, { status: "ready", geniffy_memory_id: memoryId });
        return (await getMemoryEventRow(shopId, row.id)) ?? row;
      }
      if (waited === "failed") {
        await markFailed(row.id, "Geniffy source status: failed", null);
        return (await getMemoryEventRow(shopId, row.id)) ?? row;
      }
      await updateRow(row.id, { status: "syncing" });
      return (await getMemoryEventRow(shopId, row.id)) ?? row;
    }
  }

  // Queued (or previous correction failed): resolve the old snapshot to correct().
  const oldMemoryId = await resolveOldSnapshotMemoryId(shopId, row.id, customerId);
  const text = await snapshotText(shopId, customerId);
  let sourceId: string;
  if (oldMemoryId !== null) {
    const corrected = await correct(shopId, customerId, oldMemoryId, text);
    sourceId = corrected.sourceId;
  } else if (await hasAnySnapshot(shopId, customerId, row.id)) {
    // A previous snapshot exists but is not learned yet: stay queued for retry.
    return row;
  } else {
    const saved = await remember(shopId, customerId, text);
    sourceId = saved.sourceId;
  }
  await updateRow(row.id, {
    geniffy_source_id: sourceId,
    attempts: Number(row.attempts) + 1,
    status: "syncing",
    last_error: null,
    request_id: null,
  });

  if (waitMs <= 0) {
    return (await getMemoryEventRow(shopId, row.id)) ?? row;
  }
  const waited = await waitForSource(shopId, customerId, sourceId, { timeoutMs: waitMs });
  const fresh = (await getMemoryEventRow(shopId, row.id)) ?? row;
  if (waited === "learned") {
    const memoryId = await fillSnapshotMemoryId(shopId, fresh, 6).catch(() => null);
    await updateRow(row.id, { status: "ready", geniffy_memory_id: memoryId });
  } else if (waited === "failed") {
    await markFailed(row.id, "Geniffy source status: failed", null);
  }
  return (await getMemoryEventRow(shopId, row.id)) ?? row;
}

/** Non-blocking refresh of one event against Geniffy. Returns the fresh row. */
export async function refreshMemoryEvent(
  shopId: string,
  row: MemoryEventRow,
): Promise<MemoryEventRow> {
  if (row.status === "ready" || row.status === "failed") return row;
  try {
    if (!row.geniffy_source_id) {
      if (isSnapshotId(row.id)) {
        return await completeSnapshot(shopId, row, 0);
      }
      return row; // order event not sent yet; the after() worker owns it
    }
    const status = await sourceStatus(shopId, row.customer_id, row.geniffy_source_id);
    if (status === "learned") {
      let memoryId = row.geniffy_memory_id !== null ? Number(row.geniffy_memory_id) : null;
      if (isSnapshotId(row.id) && memoryId === null) {
        memoryId = await fillSnapshotMemoryId(shopId, row).catch(() => null);
      }
      await updateRow(row.id, { status: "ready", geniffy_memory_id: memoryId });
      return (await getMemoryEventRow(shopId, row.id)) ?? row;
    }
    if (status === "failed") {
      await markFailed(row.id, "Geniffy source status: failed", null);
      return (await getMemoryEventRow(shopId, row.id)) ?? row;
    }
    await updateRow(row.id, { status: "syncing" });
    return (await getMemoryEventRow(shopId, row.id)) ?? row;
  } catch (err) {
    console.error(
      `[memory-sync] refresh failed shop=${shopId} customer=${row.customer_id} event=${row.id} requestId=${requestIdOf(err) ?? "-"}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return (await getMemoryEventRow(shopId, row.id).catch(() => null)) ?? row;
  }
}

/**
 * Bounded retry for failed events (max 3 attempts per event): rows still
 * failed with attempts < 3 are reset to pending and re-processed in after().
 * Processing itself increments attempts when it saves, so the bound holds.
 * Returns how many events were re-queued.
 */
export async function scheduleFailedRetries(shopId: string, customerId: string): Promise<number> {
  const rows = await query<MemoryEventRow>(
    `SELECT ${COLUMNS} FROM memory_events
     WHERE shop_id = ? AND customer_id = ? AND status = 'failed' ORDER BY created_at`,
    [shopId, customerId],
  );
  let triggered = 0;
  for (const row of rows) {
    if (Number(row.attempts) >= 3) continue;
    await updateRow(row.id, { status: "pending", last_error: null, request_id: null });
    const eventId = row.id;
    scheduleAfter(async () => {
      await processMemoryEvent(shopId, eventId, { waitMs: 120_000 });
    });
    triggered += 1;
  }
  return triggered;
}

/** Refresh all pending/syncing events for a customer. Returns counts after refresh. */
export async function refreshCustomerMemoryEvents(
  shopId: string,
  customerId: string,
): Promise<{ pending: number; failedEvent: MemoryEventRow | null }> {
  const rows = await query<MemoryEventRow>(
    `SELECT ${COLUMNS} FROM memory_events
     WHERE shop_id = ? AND customer_id = ? AND status IN ('pending', 'syncing')
     ORDER BY created_at`,
    [shopId, customerId],
  );
  await Promise.all(rows.map((r) => refreshMemoryEvent(shopId, r)));
  await scheduleFailedRetries(shopId, customerId);

  const after = await query<MemoryEventRow>(
    `SELECT ${COLUMNS} FROM memory_events WHERE shop_id = ? AND customer_id = ? ORDER BY created_at`,
    [shopId, customerId],
  );
  const pending = after.filter((r) => r.status === "pending" || r.status === "syncing").length;
  const failedEvent = after.filter((r) => r.status === "failed").at(-1) ?? null;
  return { pending, failedEvent };
}

async function buildOrderSentence(shopId: string, row: MemoryEventRow): Promise<string> {
  if (!row.order_id) throw new Error(`order event ${row.id} has no order_id`);
  const name = await customerName(shopId, row.customer_id);
  const orders = await query<{ order_date: string; total_paise: number; delivery_date: string | null }>(
    "SELECT order_date, total_paise, delivery_date FROM orders WHERE shop_id = ? AND id = ? LIMIT 1",
    [shopId, row.order_id],
  );
  const order = orders[0];
  if (!order) throw new Error(`order ${row.order_id} not found`);
  const items = await query<{ name: string; quantity: number; unit: string }>(
    "SELECT name, quantity, unit FROM order_items WHERE shop_id = ? AND order_id = ? ORDER BY id",
    [shopId, row.order_id],
  );
  const paidRows = await query<{ total: number | null }>(
    "SELECT COALESCE(SUM(amount_paise), 0) AS total FROM payments WHERE shop_id = ? AND customer_id = ? AND order_id = ?",
    [shopId, row.customer_id, row.order_id],
  );
  const totalPaise = Number(order.total_paise);
  const paidPaise = Number(paidRows[0]?.total ?? 0);
  const itemsText = items
    .map((i) => `${formatItemQuantity(Number(i.quantity), i.unit)} ${i.name}`)
    .join(", ");
  return (
    `On ${order.order_date}, customer ${name} (${row.customer_id}) ordered ${itemsText}. ` +
    `Total Rs ${rs(totalPaise)}, paid Rs ${rs(paidPaise)}, due Rs ${rs(totalPaise - paidPaise)}.` +
    (order.delivery_date ? ` Delivery promised ${order.delivery_date}.` : "")
  );
}

async function buildPromiseSentence(shopId: string, row: MemoryEventRow): Promise<string> {
  const promiseId = row.id.slice("mem_".length, -"_promise".length);
  const name = await customerName(shopId, row.customer_id);
  const rows = await query<{ kind: string; amount_paise: number | null; due_date: string }>(
    "SELECT kind, amount_paise, due_date FROM promises WHERE shop_id = ? AND customer_id = ? AND id = ? LIMIT 1",
    [shopId, row.customer_id, promiseId],
  );
  const promise = rows[0];
  if (!promise) throw new Error(`promise ${promiseId} not found`);
  const date = row.created_at.slice(0, 10);
  const clause =
    promise.kind === "payment"
      ? promise.amount_paise !== null
        ? `pay Rs ${rs(Number(promise.amount_paise))}`
        : "make a payment"
      : "receive delivery";
  return `On ${date}, customer ${name} (${row.customer_id}) promised to ${clause} by ${promise.due_date}.`;
}

async function buildPaymentSentence(shopId: string, row: MemoryEventRow): Promise<string> {
  const paymentId = row.id.slice("mem_".length, -"_payment".length);
  const name = await customerName(shopId, row.customer_id);
  const payments = await query<{ paid_date: string; amount_paise: number }>(
    "SELECT paid_date, amount_paise FROM payments WHERE shop_id = ? AND customer_id = ? AND id = ? LIMIT 1",
    [shopId, row.customer_id, paymentId],
  );
  const payment = payments[0];
  if (!payment) throw new Error(`payment ${paymentId} not found`);
  return `On ${payment.paid_date}, customer ${name} (${row.customer_id}) paid Rs ${rs(Number(payment.amount_paise))}.`;
}

/**
 * Drive one event to ready/failed (used from after() and retry).
 * Never re-remembers an order whose source already learned: no duplicates.
 */
export async function processMemoryEvent(
  shopId: string,
  eventId: string,
  opts: { waitMs?: number } = {},
): Promise<MemoryEventRow | null> {
  const row = await getMemoryEventRow(shopId, eventId);
  if (!row || row.status === "ready") return row;
  const waitMs = opts.waitMs ?? 120_000;

  try {
    if (isSnapshotId(row.id)) {
      return await completeSnapshot(shopId, row, waitMs);
    }

    if (row.geniffy_source_id) {
      const status = await sourceStatus(shopId, row.customer_id, row.geniffy_source_id);
      if (status === "learned") {
        await updateRow(row.id, { status: "ready" });
        return (await getMemoryEventRow(shopId, eventId)) ?? row;
      }
      if (status === "reading" || status === "waiting") {
        if (waitMs <= 0) {
          await updateRow(row.id, { status: "syncing" });
          return (await getMemoryEventRow(shopId, eventId)) ?? row;
        }
        const waited = await waitForSource(shopId, row.customer_id, row.geniffy_source_id, {
          timeoutMs: waitMs,
        });
        if (waited === "learned") {
          await updateRow(row.id, { status: "ready" });
          return (await getMemoryEventRow(shopId, eventId)) ?? row;
        }
        if (waited !== "failed") {
          await updateRow(row.id, { status: "syncing" });
          return (await getMemoryEventRow(shopId, eventId)) ?? row;
        }
        // Geniffy source failed: fall through and save again below.
      }
    }

    const sentence = isPromiseId(row.id)
      ? await buildPromiseSentence(shopId, row)
      : isPaymentId(row.id)
        ? await buildPaymentSentence(shopId, row)
        : await buildOrderSentence(shopId, row);
    const saved = await remember(shopId, row.customer_id, sentence);
    await updateRow(row.id, {
      geniffy_source_id: saved.sourceId,
      attempts: Number(row.attempts) + 1,
      status: "syncing",
      last_error: null,
      request_id: null,
    });
    const waited = await waitForSource(shopId, row.customer_id, saved.sourceId, {
      timeoutMs: waitMs,
    });
    if (waited === "learned") {
      await updateRow(row.id, { status: "ready" });
    } else if (waited === "failed") {
      await markFailed(row.id, "Geniffy source status: failed", null);
    } else {
      await updateRow(row.id, { status: "syncing" });
    }
    return (await getMemoryEventRow(shopId, eventId)) ?? row;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(
      `[memory-sync] process failed shop=${shopId} customer=${row.customer_id} event=${row.id} requestId=${requestIdOf(err) ?? "-"}: ${message}`,
    );
    await markFailed(row.id, message, requestIdOf(err)).catch(() => undefined);
    return (await getMemoryEventRow(shopId, eventId).catch(() => null)) ?? row;
  }
}

/** After a payment: save the payment memory, then update the due snapshot. */
export async function processNewPaymentMemory(
  shopId: string,
  customerId: string,
  paymentId: string,
): Promise<void> {
  for (const eventId of [`mem_${paymentId}_payment`, `mem_${paymentId}_snapshot`]) {
    await processMemoryEvent(shopId, eventId, { waitMs: 120_000 });
  }
}

/** After a promise is saved: remember the promise sentence. */
export async function processNewPromiseMemory(
  shopId: string,
  customerId: string,
  promiseId: string,
): Promise<void> {
  await processMemoryEvent(shopId, `mem_${promiseId}_promise`, { waitMs: 120_000 });
}

/** After a confirm: save the order memory, then update the due snapshot. */
export async function processNewOrderMemory(
  shopId: string,
  customerId: string,
  orderId: string,
): Promise<void> {
  const rows = await query<MemoryEventRow>(
    `SELECT ${COLUMNS} FROM memory_events WHERE shop_id = ? AND customer_id = ? AND order_id = ? ORDER BY created_at`,
    [shopId, customerId, orderId],
  );
  for (const row of rows) {
    await processMemoryEvent(shopId, row.id, { waitMs: 120_000 });
  }
}
