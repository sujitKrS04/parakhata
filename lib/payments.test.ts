/**
 * Phase 4 payments tests: T5/T6 amounts and idempotency against a throwaway
 * local Turso file DB, T8 correction against real Geniffy (throwaway gate
 * shops, cleaned in afterAll). The model is not involved in payments.
 * Note: the S001 session cases read the seeded temp DB (seedDatabase), while
 * memory-affecting cases use gate shops so demo spaces are never mutated.
 */
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  afterCallbacks: [] as Array<() => Promise<void>>,
  failNextRemember: false,
  blockSourceId: null as string | null,
  rememberSuccesses: [] as Array<{ shopId: string; sourceId: string }>,
}));

vi.mock("next/server", async (importOriginal) => {
  const orig = await importOriginal<typeof import("next/server")>();
  return {
    ...orig,
    after: (cb: () => void | Promise<void>) => {
      hoisted.afterCallbacks.push(cb as () => Promise<void>);
    },
  };
});

vi.mock("@/lib/memory", async (importOriginal) => {
  const orig = await importOriginal<typeof import("@/lib/memory")>();
  return {
    ...orig,
    remember: vi.fn(async (...args: Parameters<typeof orig.remember>) => {
      if (hoisted.failNextRemember) {
        hoisted.failNextRemember = false;
        throw Object.assign(new Error("geniffy unavailable (test)"), {
          requestId: "req-fail-1",
        });
      }
      const saved = await orig.remember(...args);
      hoisted.rememberSuccesses.push({ shopId: args[0], sourceId: saved.sourceId });
      return saved;
    }),
    sourceStatus: vi.fn(async (...args: Parameters<typeof orig.sourceStatus>) => {
      if (hoisted.blockSourceId && args[2] === hoisted.blockSourceId) return "reading" as const;
      return orig.sourceStatus(...args);
    }),
  };
});

import { POST as paymentsHandler } from "../app/api/payments/route";
import { POST as retryHandler } from "../app/api/memory-events/[id]/retry/route";
import { balanceFor } from "./calculations";
import { getDb, query } from "./db";
import {
  findMemoryBySource,
  forgetShop,
  recall,
  remember,
  waitForSource,
} from "./memory";
import { createSessionValue, SESSION_COOKIE_NAME } from "./session";
import { runMigrations } from "../scripts/migrate";
import { seedDatabase } from "../scripts/seed";
import type { CreatePaymentResponse } from "./types";

function loadEnvFile(path: string): void {
  if (!existsSync(path)) return;
  for (const raw of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}
loadEnvFile(".env.local");
loadEnvFile(".env");

process.env.SESSION_SECRET ||= "test-secret-for-vitest-only";
process.env.TURSO_DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), "parakhata-payments-")), "test.db")}`;

type NextInit = NonNullable<ConstructorParameters<typeof NextRequest>[1]>;

function authedAs(shopId: string, url: string, init: NextInit = {}): NextRequest {
  const headers = new Headers(init.headers);
  headers.set("cookie", `${SESSION_COOKIE_NAME}=${createSessionValue(shopId)}`);
  return new NextRequest(url, { ...init, headers });
}

function postJson(body: unknown): NextInit {
  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function runAfterCallbacks(): Promise<void> {
  const callbacks = hoisted.afterCallbacks.splice(0);
  for (const cb of callbacks) await cb();
}

function todayLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const runId = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const gateShops: string[] = [];

async function setupGateShop(suffix: string, withPaidOrder: boolean): Promise<string> {
  const shopId = `gate_${runId}_${suffix}`;
  gateShops.push(shopId);
  const db = getDb();
  const now = "2026-12-17T09:00:00.000Z";
  await db.execute({
    sql: "INSERT INTO shops (id, name, created_at) VALUES (?, ?, ?)",
    args: [shopId, `Gate Shop ${suffix}`, now],
  });
  for (const [id, name, pack, price] of [
    ["P001", "Basmati Rice", "1 kg", 6000],
    ["P002", "Wheat Atta", "1 kg", 4000],
    ["P003", "Mustard Oil", "1 L", 21000],
  ] as const) {
    await db.execute({
      sql: "INSERT INTO products (shop_id, id, name, pack_size, price_paise) VALUES (?, ?, ?, ?, ?)",
      args: [shopId, id, name, pack, price],
    });
  }
  await db.execute({
    sql: "INSERT INTO customers (shop_id, id, name, phone, created_at) VALUES (?, 'C001', 'Gate Payer', '9000000002', ?)",
    args: [shopId, now],
  });
  if (withPaidOrder) {
    await db.execute({
      sql: "INSERT INTO orders (id, shop_id, customer_id, order_date, total_paise, delivery_date, created_at) VALUES (?, ?, 'C001', '2026-12-09', 90000, '2026-12-10', '2026-12-09T09:00:00.000Z')",
      args: [`ord_gate_${suffix}`, shopId],
    });
    await db.execute({
      sql: "INSERT INTO payments (id, shop_id, customer_id, order_id, amount_paise, method, idempotency_key, paid_date, created_at) VALUES (?, ?, 'C001', ?, 45000, 'cash', ?, '2026-12-09', '2026-12-09T10:00:00.000Z')",
      args: [`pay_gate_${suffix}`, shopId, `ord_gate_${suffix}`, `gate-${suffix}-pay`],
    });
  }
  return shopId;
}

/** Seed a snapshot fact in Geniffy and its memory_events row. Returns its source id. */
async function seedSnapshotMemory(shopId: string, wait: boolean): Promise<string> {
  const today = todayLocal();
  const saved = await remember(
    shopId,
    "C001",
    `As of ${today}, customer Gate Payer (C001) owes Rs 450.`,
  );
  let memoryId: number | null = null;
  if (wait) {
    await waitForSource(shopId, "C001", saved.sourceId, { timeoutMs: 180_000 });
    const found = await findMemoryBySource(shopId, "C001", saved.sourceId, "Rs 450");
    memoryId = found?.memoryId ?? null;
  }
  const now = new Date().toISOString();
  await getDb().execute({
    sql: "INSERT INTO memory_events (id, shop_id, customer_id, order_id, status, geniffy_source_id, geniffy_memory_id, attempts, created_at, updated_at) VALUES (?, ?, 'C001', NULL, ?, ?, ?, 1, ?, ?)",
    args: [`mem_seed_${shopId}_snapshot`, shopId, wait ? "ready" : "pending", saved.sourceId, memoryId, now, now],
  });
  return saved.sourceId;
}

beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
}, 300_000);

beforeEach(() => {
  hoisted.afterCallbacks.length = 0;
  hoisted.failNextRemember = false;
});

afterAll(async () => {
  const failures: string[] = [];
  for (const shopId of gateShops) {
    try {
      await forgetShop(shopId);
    } catch (err) {
      failures.push(`${shopId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (failures.length > 0) throw new Error(`cleanup failed: ${failures.join("; ")}`);
}, 180_000);

describe("payments (Phase 4)", () => {
  it("T6: duplicate idempotency key returns the original payment and creates nothing new", async () => {
    const shopId = await setupGateShop("dup", true);
    const body = postJson({ customerId: "C001", amountPaise: 10000, idempotencyKey: "dup-key-1", method: "cash" });

    const first = await paymentsHandler(authedAs(shopId, "http://localhost/api/payments", body));
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as CreatePaymentResponse;
    expect(firstBody.duplicate).toBe(false);
    expect(firstBody.dueAfterPaise).toBe(35000);

    const second = await paymentsHandler(authedAs(shopId, "http://localhost/api/payments", body));
    expect(second.status).toBe(200);
    const secondBody = (await second.json()) as CreatePaymentResponse;
    expect(secondBody.duplicate).toBe(true);
    expect(secondBody.paymentId).toBe(firstBody.paymentId);
    expect(secondBody.dueAfterPaise).toBe(35000);

    const rows = await query<{ n: number }>(
      "SELECT COUNT(*) AS n FROM payments WHERE shop_id = ? AND idempotency_key = 'dup-key-1'",
      [shopId],
    );
    expect(Number(rows[0]?.n)).toBe(1);
    expect((await balanceFor(shopId, "C001")).duePaise).toBe(35000);
  }, 300_000);

  it("amount greater than due is rejected; zero amount is rejected", async () => {
    const shopId = await setupGateShop("overpay", true);
    const tooMuch = await paymentsHandler(
      authedAs(shopId, "http://localhost/api/payments", postJson({ customerId: "C001", amountPaise: 99999900, idempotencyKey: "over-1" })),
    );
    expect(tooMuch.status).toBe(400);
    const tooMuchBody = (await tooMuch.json()) as { error: { code: string } };
    expect(tooMuchBody.error.code).toBe("bad_request");

    const zero = await paymentsHandler(
      authedAs(shopId, "http://localhost/api/payments", postJson({ customerId: "C001", amountPaise: 0, idempotencyKey: "over-2" })),
    );
    expect(zero.status).toBe(400);
  }, 300_000);

  it("other shop's customer and other customer's order return 404", async () => {
    const otherCustomer = await paymentsHandler(
      authedAs("S001", "http://localhost/api/payments", postJson({ customerId: "C101", amountPaise: 100, idempotencyKey: "xshop-1" })),
    );
    expect(otherCustomer.status).toBe(404);

    const otherOrder = await paymentsHandler(
      authedAs(
        "S001",
        "http://localhost/api/payments",
        postJson({ customerId: "C001", amountPaise: 100, orderId: "ord_seed_priya_1", idempotencyKey: "xshop-2" }),
      ),
    );
    expect(otherOrder.status).toBe(404);
  }, 300_000);

  it("T8: after a Rs 200 payment the next recall shows the new due as current", async () => {
    const shopId = await setupGateShop("t8", true);
    await seedSnapshotMemory(shopId, true);

    const res = await paymentsHandler(
      authedAs(
        shopId,
        "http://localhost/api/payments",
        postJson({ customerId: "C001", amountPaise: 20000, idempotencyKey: "t8-pay-1", method: "cash" }),
      ),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as CreatePaymentResponse;
    expect(body.dueAfterPaise).toBe(25000);

    await runAfterCallbacks();

    const events = await query<{ id: string; status: string; geniffy_memory_id: number | null }>(
      `SELECT id, status, geniffy_memory_id FROM memory_events
       WHERE shop_id = ? AND id IN (?, ?) ORDER BY id`,
      [shopId, `mem_${body.paymentId}_payment`, `mem_${body.paymentId}_snapshot`],
    );
    expect(events).toHaveLength(2);
    expect(events.every((e) => e.status === "ready")).toBe(true);
    const snapshot = events.find((e) => e.id.endsWith("_snapshot"));
    expect(snapshot?.geniffy_memory_id).not.toBeNull();

    const deadline = Date.now() + 180_000;
    let text = "";
    for (;;) {
      const recalled = await recall(shopId, "C001", "How much does Gate Payer owe?");
      text = recalled.text ?? "";
      if (/(owes|owed) Rs 250/.test(text) && !/(owes|owed) Rs 450/.test(text)) break;
      if (Date.now() > deadline) throw new Error("recall never showed only the corrected due Rs 250");
      await sleep(5000);
    }
    expect(text).not.toMatch(/(owes|owed) Rs 450/);
    expect((await balanceFor(shopId, "C001")).duePaise).toBe(25000);
  }, 600_000);

  it("correction is retried and completed once the old snapshot has learned", async () => {
    const shopId = await setupGateShop("queued", true);
    const seedSourceId = await seedSnapshotMemory(shopId, false);

    const res = await paymentsHandler(
      authedAs(
        shopId,
        "http://localhost/api/payments",
        postJson({ customerId: "C001", amountPaise: 20000, idempotencyKey: "queued-pay-1", method: "cash" }),
      ),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as CreatePaymentResponse;
    const snapshotEventId = `mem_${body.paymentId}_snapshot`;

    hoisted.blockSourceId = seedSourceId;
    await runAfterCallbacks();
    hoisted.blockSourceId = null;

    const queued = await query<{ status: string; geniffy_source_id: string | null }>(
      "SELECT status, geniffy_source_id FROM memory_events WHERE shop_id = ? AND id = ?",
      [shopId, snapshotEventId],
    );
    expect(queued[0]?.status).toBe("pending");
    expect(queued[0]?.geniffy_source_id).toBeNull();

    await waitForSource(shopId, "C001", seedSourceId, { timeoutMs: 180_000 });

    const retried = await retryHandler(
      authedAs(shopId, `http://localhost/api/memory-events/${snapshotEventId}/retry`, { method: "POST" }),
      { params: Promise.resolve({ id: snapshotEventId }) },
    );
    expect(retried.status).toBe(200);
    await runAfterCallbacks();

    const done = await query<{ status: string; geniffy_memory_id: number | null }>(
      "SELECT status, geniffy_memory_id FROM memory_events WHERE shop_id = ? AND id = ?",
      [shopId, snapshotEventId],
    );
    expect(done[0]?.status).toBe("ready");
    expect(done[0]?.geniffy_memory_id).not.toBeNull();
  }, 600_000);
});
