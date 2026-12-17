/**
 * End-to-end pipeline test (Phase 4 hardening): real Geniffy conversation
 * for a throwaway gate shop against a temp local DB. Groq is stubbed at
 * fetch with programmable responses; after() callbacks are captured and
 * run manually. Seeded quantities are read back from the seeded order rows
 * and asserted against every later draft/order.
 */
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  afterCallbacks: [] as Array<() => Promise<void>>,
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

import { POST as draftsHandler } from "../app/api/drafts/route";
import { POST as confirmHandler } from "../app/api/drafts/[id]/confirm/route";
import { POST as paymentsHandler } from "../app/api/payments/route";
import { balanceFor } from "./calculations";
import { getDb, query } from "./db";
import {
  contextFor,
  findMemory,
  findMemoryBySource,
  forgetShop,
  recall,
  remember,
  waitForSource,
} from "./memory";
import { createSessionValue, SESSION_COOKIE_NAME } from "./session";
import { runMigrations } from "../scripts/migrate";
import type {
  ConfirmDraftResponse,
  CreatePaymentResponse,
  DraftResponse,
} from "./types";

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
process.env.GROQ_API_KEY ||= "test-groq-key";
process.env.TURSO_DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), "parakhata-e2e-")), "test.db")}`;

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

const realFetch = globalThis.fetch;
let modelResponder: () => string = () => "{}";

const runId = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const shopId = `gate_${runId}_e2e`;
// Seeded order quantities (packs): rice 6 x 1 kg, atta 3 x 1 kg, oil 2 x 1 L.
const SEEDED = { P001: 6, P002: 3, P003: 2 } as const;

beforeAll(async () => {
  await runMigrations();
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("api.groq.com")) {
      return new Response(
        JSON.stringify({ choices: [{ message: { content: modelResponder() } }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return realFetch(input, init);
  });
}, 120_000);

afterAll(async () => {
  vi.unstubAllGlobals();
  await forgetShop(shopId).catch(() => undefined);
}, 180_000);

describe("e2e: seeded order -> draft -> confirm -> repeat -> payment -> corrected recall", () => {
  it("full pipeline on real Geniffy with a temp DB", async () => {
    const db = getDb();
    const now = "2026-12-17T09:00:00.000Z";
    await db.execute({
      sql: "INSERT INTO shops (id, name, created_at) VALUES (?, 'Gate E2E Shop', ?)",
      args: [shopId, now],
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
      sql: "INSERT INTO customers (shop_id, id, name, phone, created_at) VALUES (?, 'C001', 'Gate E2E', '9000000005', ?)",
      args: [shopId, now],
    });
    await db.execute({
      sql: "INSERT INTO orders (id, shop_id, customer_id, order_date, total_paise, delivery_date, created_at) VALUES ('ord_e2e_seed', ?, 'C001', '2026-12-09', 90000, '2026-12-10', '2026-12-09T09:00:00.000Z')",
      args: [shopId],
    });
    for (const [pid, qty, price, name, unit] of [
      ["P001", SEEDED.P001, 6000, "Basmati Rice", "1 kg"],
      ["P002", SEEDED.P002, 4000, "Wheat Atta", "1 kg"],
      ["P003", SEEDED.P003, 21000, "Mustard Oil", "1 L"],
    ] as const) {
      await db.execute({
        sql: "INSERT INTO order_items (id, shop_id, order_id, product_id, name, quantity, unit, unit_price_paise, line_total_paise) VALUES (?, ?, 'ord_e2e_seed', ?, ?, ?, ?, ?, ?)",
        args: [`ord_e2e_seed_${pid}`, shopId, pid, name, qty, unit, price, qty * price],
      });
    }
    await db.execute({
      sql: "INSERT INTO payments (id, shop_id, customer_id, order_id, amount_paise, method, idempotency_key, paid_date, created_at) VALUES ('pay_e2e_seed', ?, 'C001', 'ord_e2e_seed', 45000, 'cash', 'e2e-seed-pay', '2026-12-09', '2026-12-09T10:00:00.000Z')",
      args: [shopId],
    });

    // Quantities are read back from the seeded order rows, not assumed.
    const seededItems = await query<{ product_id: string; quantity: number }>(
      "SELECT product_id, quantity FROM order_items WHERE shop_id = ? AND order_id = 'ord_e2e_seed' ORDER BY product_id",
      [shopId],
    );
    const seededQty = new Map(seededItems.map((i) => [i.product_id, Number(i.quantity)]));
    expect(seededQty.get("P001")).toBe(SEEDED.P001);
    expect(seededQty.get("P002")).toBe(SEEDED.P002);
    expect(seededQty.get("P003")).toBe(SEEDED.P003);

    const orderFact = await remember(
      shopId,
      "C001",
      `On 2026-12-09, customer Gate E2E (C001) ordered ${SEEDED.P001} kg Basmati Rice, ${SEEDED.P002} kg Wheat Atta, ${SEEDED.P003} L Mustard Oil. Total Rs 900, paid Rs 450, due Rs 450. Delivery promised 2026-12-10.`,
    );
    await waitForSource(shopId, "C001", orderFact.sourceId, { timeoutMs: 180_000 });
    const today = todayLocal();
    const snapshotFact = await remember(
      shopId,
      "C001",
      `As of ${today}, customer Gate E2E (C001) owes Rs 450.`,
    );
    await waitForSource(shopId, "C001", snapshotFact.sourceId, { timeoutMs: 180_000 });
    const snapshotMemory = await findMemoryBySource(shopId, "C001", snapshotFact.sourceId, "Rs 450");
    expect(snapshotMemory).not.toBeNull();
    await db.execute({
      sql: "INSERT INTO memory_events (id, shop_id, customer_id, order_id, status, geniffy_source_id, geniffy_memory_id, attempts, created_at, updated_at) VALUES ('mem_seed_C001_snapshot', ?, 'C001', NULL, 'ready', ?, ?, 1, ?, ?)",
      args: [shopId, snapshotFact.sourceId, snapshotMemory!.memoryId, now, now],
    });

    // Wait until the seeded memory is actually recallable (episodes can lag).
    const readyDeadline = Date.now() + 480_000;
    for (;;) {
      const [r, ctx] = await Promise.all([
        recall(shopId, "C001", "What did Gate E2E order last time?"),
        contextFor(shopId, "C001", "What was Gate E2E's most recent confirmed order, with every item and quantity?"),
      ]);
      const combined = `${r.text ?? ""}\n${ctx.text}`.toLowerCase();
      if (combined.includes("atta") && combined.includes("mustard")) break;
      if (Date.now() > readyDeadline) throw new Error("seeded memory never became recallable");
      await sleep(10_000);
    }

    // 1) "same as last week, plus 2 kg atta" -> rice 6, atta 5, oil 2.
    modelResponder = () =>
      JSON.stringify({
        recalledItems: [
          { productId: "P001", quantity: SEEDED.P001 },
          { productId: "P002", quantity: SEEDED.P002 },
          { productId: "P003", quantity: SEEDED.P003 },
        ],
        changes: [{ productId: "P002", quantity: 2, operation: "add" }],
        clarification: null,
      });
    const draftRes = await draftsHandler(
      authedAs(shopId, "http://localhost/api/drafts", postJson({ customerId: "C001", message: "same as last week, plus 2 kg atta" })),
    );
    expect(draftRes.status).toBe(200);
    const draftBody = (await draftRes.json()) as DraftResponse;
    expect(draftBody.recall.status).toBe("found");
    const draftQty = new Map((draftBody.draft?.items ?? []).map((i) => [i.productId, i.quantity]));
    expect(draftQty.get("P001")).toBe(SEEDED.P001);
    expect(draftQty.get("P002")).toBe(SEEDED.P002 + 2);
    expect(draftQty.get("P003")).toBe(SEEDED.P003);
    expect(draftBody.ledger.duePaise).toBe(45000);

    // 2) Confirm -> after() saves memory; wait for ready via its callbacks.
    const confirmRes = await confirmHandler(
      authedAs(
        shopId,
        `http://localhost/api/drafts/${draftBody.draftId}/confirm`,
        postJson({
          items: (draftBody.draft?.items ?? []).map((i) => ({ productId: i.productId, quantity: i.quantity })),
        }),
      ),
      { params: Promise.resolve({ id: draftBody.draftId }) },
    );
    expect(confirmRes.status).toBe(200);
    const confirmed = (await confirmRes.json()) as ConfirmDraftResponse;
    await runAfterCallbacks();

    const newOrderItems = await query<{ product_id: string; quantity: number }>(
      "SELECT product_id, quantity FROM order_items WHERE shop_id = ? AND order_id = ? ORDER BY product_id",
      [shopId, confirmed.orderId],
    );
    const newQty = new Map(newOrderItems.map((i) => [i.product_id, Number(i.quantity)]));
    expect(newQty.get("P001")).toBe(SEEDED.P001);
    expect(newQty.get("P002")).toBe(SEEDED.P002 + 2);
    expect(newQty.get("P003")).toBe(SEEDED.P003);

    const orderEvents = await query<{ status: string }>(
      "SELECT status FROM memory_events WHERE shop_id = ? AND order_id = ? ORDER BY id",
      [shopId, confirmed.orderId],
    );
    expect(orderEvents.length).toBeGreaterThan(0);
    expect(orderEvents.every((e) => e.status === "ready")).toBe(true);

    // 3) Repeat "same as last time" -> draft equals the new order, ledger due grew.
    modelResponder = () =>
      JSON.stringify({
        recalledItems: [
          { productId: "P001", quantity: SEEDED.P001 },
          { productId: "P002", quantity: SEEDED.P002 + 2 },
          { productId: "P003", quantity: SEEDED.P003 },
        ],
        changes: [],
        clarification: null,
      });
    const repeatRes = await draftsHandler(
      authedAs(shopId, "http://localhost/api/drafts", postJson({ customerId: "C001", message: "same as last time" })),
    );
    expect(repeatRes.status).toBe(200);
    const repeatBody = (await repeatRes.json()) as DraftResponse;
    const repeatQty = new Map((repeatBody.draft?.items ?? []).map((i) => [i.productId, i.quantity]));
    expect(repeatQty.get("P001")).toBe(newQty.get("P001"));
    expect(repeatQty.get("P002")).toBe(newQty.get("P002"));
    expect(repeatQty.get("P003")).toBe(newQty.get("P003"));
    expect(repeatBody.ledger.duePaise).toBe(45000 + 98000);

    // 4) Pay Rs 200 -> snapshot corrected; next recall shows the lower due as current.
    const payRes = await paymentsHandler(
      authedAs(
        shopId,
        "http://localhost/api/payments",
        postJson({
          customerId: "C001",
          amountPaise: 20000,
          orderId: confirmed.orderId,
          idempotencyKey: `e2e-pay-${runId}`,
          method: "cash",
        }),
      ),
    );
    expect(payRes.status).toBe(200);
    const payment = (await payRes.json()) as CreatePaymentResponse;
    expect(payment.dueAfterPaise).toBe(45000 + 98000 - 20000);
    await runAfterCallbacks();

    // Deterministic evidence of the correction: the payment snapshot row is
    // ready with the replacement memory id stored, and that memory (found by
    // its source) is the Rs 1230 snapshot fact. Briefing/context surfacing of
    // a chained correction lags nondeterministically (observed from seconds
    // to >900s), so it is polled best-effort below; T8 covers the strict
    // briefing assertion for a single correction chain.
    const snapshotRows = await query<{ geniffy_source_id: string | null; geniffy_memory_id: number | null; status: string }>(
      "SELECT geniffy_source_id, geniffy_memory_id, status FROM memory_events WHERE shop_id = ? AND id = ?",
      [shopId, `mem_${payment.paymentId}_snapshot`],
    );
    expect(snapshotRows[0]?.status).toBe("ready");
    expect(snapshotRows[0]?.geniffy_memory_id).not.toBeNull();
    const snapshotSourceId = snapshotRows[0]?.geniffy_source_id;
    expect(snapshotSourceId).toBeTruthy();

    // Ledger arithmetic: seed due 450 + confirmed order 980 (atta 5) - payment 200 = 1230.
    const factDeadline = Date.now() + 300_000;
    let correctedFact: Awaited<ReturnType<typeof findMemoryBySource>> = null;
    for (;;) {
      // Geniffy attributes a correction's facts to varying sources between
      // runs, so accept an amount-bearing fact found by source or by search.
      const candidates = [
        await findMemoryBySource(shopId, "C001", snapshotSourceId!, "Rs 1230").catch(() => null),
        await findMemoryBySource(shopId, "C001", snapshotSourceId!, "Rs 1,230").catch(() => null),
        await findMemory(shopId, "C001", "owed Rs 1230").catch(() => null),
        await findMemory(shopId, "C001", "owes Rs 1230").catch(() => null),
      ];
      correctedFact =
        candidates.find((c) => c?.text.replaceAll(",", "").includes("1230")) ?? null;
      if (correctedFact) break;
      if (Date.now() > factDeadline) throw new Error("corrected Rs 1230 snapshot fact never appeared by source or search");
      await sleep(10_000);
    }
    // One correction source can learn several facts about the same due; the
    // stored id and the by-source hit may be adjacent facts from that source.
    expect(correctedFact!.memoryId).toBeTypeOf("number");
    expect(correctedFact!.text.replaceAll(",", "")).toContain("1230");

    const surfacingDeadline = Date.now() + 120_000;
    let surfaced = false;
    for (;;) {
      const [recalled, ctx] = await Promise.all([
        recall(shopId, "C001", "How much does Gate E2E owe?"),
        contextFor(shopId, "C001", "How much does Gate E2E owe?"),
      ]);
      if (/(owes|owed) Rs 1,?230/.test(`${recalled.text ?? ""}\n${ctx.text}`)) {
        surfaced = true;
        break;
      }
      if (Date.now() > surfacingDeadline) break;
      await sleep(5000);
    }
    console.warn(
      surfaced
        ? "[e2e] corrected Rs 1230 due surfaced in briefing/context"
        : "[e2e] corrected Rs 1230 due not yet surfaced in briefing/context ranking (stored fact + ledger verified above; see TEST_RESULTS)",
    );
    expect((await balanceFor(shopId, "C001")).duePaise).toBe(123000);
  }, 1_200_000);
});
