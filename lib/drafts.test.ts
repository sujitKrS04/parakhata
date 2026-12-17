/**
 * Phase 3 pipeline tests (T1-T4 + syncing + double-confirm).
 * Real Geniffy memory (throwaway gate shops, cleaned in afterAll) and a
 * throwaway local Turso file DB. Gemini is stubbed at fetch; Geniffy calls
 * pass through to the real SDK via lib/memory with spy wrappers.
 * Note: tests using shop S001 read the seeded memory from db:seed-memory;
 * the T1/T2/T3 flow tests below use their own gate shop instead.
 */
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  order: [] as string[],
  failNextRemember: false,
  rememberSuccesses: [] as Array<{ shopId: string; sourceId: string }>,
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

vi.mock("@/lib/memory", async (importOriginal) => {
  const orig = await importOriginal<typeof import("@/lib/memory")>();
  return {
    ...orig,
    recall: vi.fn(async (...args: Parameters<typeof orig.recall>) => {
      hoisted.order.push("recall");
      return orig.recall(...args);
    }),
    contextFor: vi.fn(async (...args: Parameters<typeof orig.contextFor>) => {
      hoisted.order.push("contextFor");
      return orig.contextFor(...args);
    }),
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
  };
});

import { POST as draftsHandler } from "../app/api/drafts/route";
import { POST as confirmHandler } from "../app/api/drafts/[id]/confirm/route";
import { GET as memoryEventHandler } from "../app/api/memory-events/[id]/route";
import { POST as retryHandler } from "../app/api/memory-events/[id]/retry/route";
import { getDb, query } from "./db";
import { contextFor, forgetShop, recall, remember, waitForSource } from "./memory";
import {
  createSessionValue,
  SESSION_COOKIE_NAME,
} from "./session";
import { runMigrations } from "../scripts/migrate";
import { seedDatabase } from "../scripts/seed";
import type { DraftResponse, MemoryEvent } from "./types";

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
process.env.GEMINI_API_KEY ||= "test-gemini-key";
process.env.TURSO_DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), "parakhata-drafts-")), "test.db")}`;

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

const realFetch = globalThis.fetch;
const defaultGemini = () =>
  JSON.stringify({
    recalledItems: [
      { productId: "P001", quantity: 6 },
      { productId: "P002", quantity: 3 },
      { productId: "P003", quantity: 2 },
    ],
    changes: [],
    clarification: null,
  });
let geminiResponder: () => string = defaultGemini;

async function runAfterCallbacks(): Promise<void> {
  const callbacks = hoisted.afterCallbacks.splice(0);
  for (const cb of callbacks) await cb();
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Briefing/context content varies between calls; an incomplete recall correctly yields a clarification, so poll briefly. */
async function callDraftsUntil(
  shopId: string,
  message: string,
  predicate: (body: DraftResponse) => boolean,
  attempts = 3,
): Promise<DraftResponse> {
  let last: DraftResponse | null = null;
  for (let i = 0; i < attempts; i += 1) {
    const res = await draftsHandler(
      authedAs(shopId, "http://localhost/api/drafts", postJson({ customerId: "C001", message })),
    );
    expect(res.status).toBe(200);
    last = (await res.json()) as DraftResponse;
    if (predicate(last)) return last;
    await sleep(3000);
  }
  return last as DraftResponse;
}

const runId = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const gateShops: string[] = [];
let t1Shop = "";

async function setupGateShop(suffix: string, withOrder: boolean): Promise<string> {
  const shopId = `gate_${runId}_${suffix}`;
  gateShops.push(shopId);
  const db = getDb();
  await db.execute({
    sql: "INSERT INTO shops (id, name, created_at) VALUES (?, ?, ?)",
    args: [shopId, `Gate Shop ${suffix}`, "2026-12-17T09:00:00.000Z"],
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
    sql: "INSERT INTO customers (shop_id, id, name, phone, created_at) VALUES (?, 'C001', 'Gate Rahul', '9000000001', ?)",
    args: [shopId, "2026-12-17T09:00:00.000Z"],
  });
  if (withOrder) {
    await db.execute({
      sql: "INSERT INTO orders (id, shop_id, customer_id, order_date, total_paise, delivery_date, created_at) VALUES (?, ?, 'C001', '2026-12-09', 90000, '2026-12-10', '2026-12-09T09:00:00.000Z')",
      args: [`ord_gate_${suffix}`, shopId],
    });
    for (const [pid, qty, price] of [
      ["P001", 6, 6000],
      ["P002", 3, 4000],
      ["P003", 2, 21000],
    ] as const) {
      await db.execute({
        sql: "INSERT INTO order_items (id, shop_id, order_id, product_id, name, quantity, unit, unit_price_paise, line_total_paise) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        args: [
          `ord_gate_${suffix}_${pid}`,
          shopId,
          `ord_gate_${suffix}`,
          pid,
          pid === "P001" ? "Basmati Rice" : pid === "P002" ? "Wheat Atta" : "Mustard Oil",
          qty,
          pid === "P003" ? "1 L" : "1 kg",
          price,
          qty * price,
        ],
      });
    }
    await db.execute({
      sql: "INSERT INTO payments (id, shop_id, customer_id, order_id, amount_paise, method, idempotency_key, paid_date, created_at) VALUES (?, ?, 'C001', ?, 45000, 'cash', ?, '2026-12-09', '2026-12-09T10:00:00.000Z')",
      args: [`pay_gate_${suffix}`, shopId, `ord_gate_${suffix}`, `gate-${suffix}-pay`],
    });
  }
  return shopId;
}

async function seedGateMemory(shopId: string): Promise<void> {
  const orderFact = await remember(
    shopId,
    "C001",
    "On 2026-12-09, customer Gate Rahul (C001) ordered 6 kg Basmati Rice, 3 kg Wheat Atta, 2 L Mustard Oil. Total Rs 900, paid Rs 450, due Rs 450. Delivery promised 2026-12-10.",
  );
  await waitForSource(shopId, "C001", orderFact.sourceId, { timeoutMs: 180_000 });
  const snapshot = await remember(
    shopId,
    "C001",
    "As of 2026-12-17, customer Gate Rahul (C001) owes Rs 450.",
  );
  await waitForSource(shopId, "C001", snapshot.sourceId, { timeoutMs: 180_000 });
}

beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("generativelanguage.googleapis.com")) {
      hoisted.order.push("gemini");
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: geminiResponder() }] } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return realFetch(input, init);
  });
  t1Shop = await setupGateShop("t1", true);
  await seedGateMemory(t1Shop);
  // Episodes/facts for later items can lag learning by minutes; wait until
  // the seeded memory is actually recallable (same check seed-memory makes).
  const deadline = Date.now() + 480_000;
  for (;;) {
    const [r, ctx] = await Promise.all([
      recall(t1Shop, "C001", "What did Gate Rahul order last time?"),
      contextFor(t1Shop, "C001", "What was Gate Rahul's most recent confirmed order, with every item and quantity?"),
    ]);
    const combined = `${r.text ?? ""}\n${ctx.text}`.toLowerCase();
    if (combined.includes("atta") && combined.includes("mustard")) break;
    if (Date.now() > deadline) throw new Error("gate memory never became recallable (atta/mustard missing)");
    await sleep(10_000);
  }
  hoisted.order.length = 0;
}, 900_000);

beforeEach(() => {
  geminiResponder = defaultGemini;
  hoisted.order.length = 0;
  hoisted.afterCallbacks.length = 0;
});

afterAll(async () => {
  vi.unstubAllGlobals();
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

describe("drafts pipeline", () => {
  it("T1: recall then contextFor run before the LLM; all three recalled items survive", async () => {
    const body = await callDraftsUntil(
      t1Shop,
      "same as last time",
      (b) => (b.draft?.items.length ?? 0) === 3,
    );
    expect(body.recall.status).toBe("found");
    expect(body.recall.text).toContain("Basmati Rice");
    expect(body.draft?.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ productId: "P001", quantity: 6 }),
        expect.objectContaining({ productId: "P002", quantity: 3 }),
        expect.objectContaining({ productId: "P003", quantity: 2 }),
      ]),
    );
    expect(body.draft?.totalPaise).toBe(90000);
    expect(body.ledger.duePaise).toBe(45000);
    const iRecall = hoisted.order.indexOf("recall");
    const iContext = hoisted.order.indexOf("contextFor");
    const iGemini = hoisted.order.indexOf("gemini");
    expect(iRecall).toBeGreaterThanOrEqual(0);
    expect(iContext).toBeGreaterThan(iRecall);
    expect(iGemini).toBeGreaterThan(iContext);
  }, 300_000);

  it("repeat with change: plus 2 kg atta -> atta 5, rice 6, oil 2", async () => {
    geminiResponder = () =>
      JSON.stringify({
        recalledItems: [
          { productId: "P001", quantity: 6 },
          { productId: "P002", quantity: 3 },
          { productId: "P003", quantity: 2 },
        ],
        changes: [{ productId: "P002", quantity: 2, operation: "add" }],
        clarification: null,
      });
    const body = await callDraftsUntil(
      t1Shop,
      "same as last week, plus 2 kg atta",
      (b) => b.draft?.items.some((i) => i.productId === "P002" && i.quantity === 5) ?? false,
    );
    const byId = new Map((body.draft?.items ?? []).map((i) => [i.productId, i.quantity]));
    expect(byId.get("P001")).toBe(6);
    expect(byId.get("P002")).toBe(5);
    expect(byId.get("P003")).toBe(2);
  }, 300_000);

  it("T2: empty memory -> empty, no draft, no Turso fallback", async () => {
    const res = await draftsHandler(
      authedAs("S002", "http://localhost/api/drafts", postJson({ customerId: "C101", message: "same as last time" })),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as DraftResponse;
    expect(body.recall.status).toBe("empty");
    expect(body.recall.text).toBeUndefined();
    expect(body.draft).toBeUndefined();
    expect(body.ledger.duePaise).toBe(0);
  }, 300_000);

  it("T2: recall failure -> error with requestId, no draft", async () => {
    vi.mocked(recall).mockRejectedValueOnce(
      Object.assign(new Error("geniffy down (test)"), { requestId: "req-test-1" }),
    );
    const res = await draftsHandler(
      authedAs(t1Shop, "http://localhost/api/drafts", postJson({ customerId: "C001", message: "same as last time" })),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as DraftResponse;
    expect(body.recall.status).toBe("error");
    expect(body.recall.requestId).toBe("req-test-1");
    expect(body.draft).toBeUndefined();
    expect(body.ledger.duePaise).toBe(45000);
  }, 300_000);

  it("T3: invalid Gemini JSON is rejected into a clarification with no items", async () => {
    geminiResponder = () => "this is not json";
    const res = await draftsHandler(
      authedAs(t1Shop, "http://localhost/api/drafts", postJson({ customerId: "C001", message: "same as last time" })),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as DraftResponse;
    expect(body.recall.status).toBe("found");
    expect(body.draft?.items).toEqual([]);
    expect(body.draft?.clarification).toBeTruthy();
  }, 300_000);

  it("T3: unknown catalogue product from Gemini is rejected into a clarification", async () => {
    geminiResponder = () =>
      JSON.stringify({
        recalledItems: [{ productId: "P999", quantity: 1 }],
        changes: [],
        clarification: null,
      });
    const res = await draftsHandler(
      authedAs(t1Shop, "http://localhost/api/drafts", postJson({ customerId: "C001", message: "same as last time" })),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as DraftResponse;
    expect(body.draft?.items).toEqual([]);
    expect(body.draft?.clarification).toBeTruthy();
  }, 300_000);

  it("one unfinished event -> syncing, no draft", async () => {
    const shopId = await setupGateShop("sync", false);
    const saved = await remember(
      shopId,
      "C001",
      "On 2026-12-17, customer Gate Rahul (C001) ordered 1 kg Basmati Rice.",
    );
    await getDb().execute({
      sql: "INSERT INTO memory_events (id, shop_id, customer_id, order_id, status, geniffy_source_id, attempts, created_at, updated_at) VALUES (?, ?, 'C001', NULL, 'pending', ?, 1, ?, ?)",
      args: [
        "mem_gate_sync_pending",
        shopId,
        saved.sourceId,
        new Date().toISOString(),
        new Date().toISOString(),
      ],
    });
    const res = await draftsHandler(
      authedAs(shopId, "http://localhost/api/drafts", postJson({ customerId: "C001", message: "same as last time" })),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as DraftResponse;
    expect(body.recall.status).toBe("syncing");
    expect(body.draft).toBeUndefined();
  }, 300_000);
});

describe("confirm + memory events", () => {
  it("double confirm creates exactly one order; after() saves memory to ready", async () => {
    const shopId = await setupGateShop("confirm", false);
    await getDb().execute({
      sql: "INSERT INTO drafts (id, shop_id, customer_id, message, items_json, total_paise, status, created_at) VALUES ('draft_gate_1', ?, 'C001', 'same as last time', '[]', 0, 'open', ?)",
      args: [shopId, new Date().toISOString()],
    });
    const ctx = { params: Promise.resolve({ id: "draft_gate_1" }) };
    const body = postJson({ items: [{ productId: "P001", quantity: 2 }, { productId: "P002", quantity: 1 }] });

    const first = await confirmHandler(authedAs(shopId, "http://localhost/api/drafts/draft_gate_1/confirm", body), ctx);
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as { orderId: string; memoryEventId: string; memoryStatus: string };
    expect(firstBody.memoryStatus).toBe("pending");

    await runAfterCallbacks();

    const second = await confirmHandler(authedAs(shopId, "http://localhost/api/drafts/draft_gate_1/confirm", body), ctx);
    expect(second.status).toBe(200);
    const secondBody = (await second.json()) as { orderId: string };
    expect(secondBody.orderId).toBe(firstBody.orderId);

    const orders = await query<{ n: number }>(
      "SELECT COUNT(*) AS n FROM orders WHERE shop_id = ? AND id = ?",
      [shopId, firstBody.orderId],
    );
    expect(Number(orders[0]?.n)).toBe(1);

    const events = await query<{ id: string; status: string; geniffy_memory_id: number | null }>(
      "SELECT id, status, geniffy_memory_id FROM memory_events WHERE shop_id = ? AND order_id = ? ORDER BY id",
      [shopId, firstBody.orderId],
    );
    expect(events).toHaveLength(2);
    expect(events.every((e) => e.status === "ready")).toBe(true);
    const snapshot = events.find((e) => e.id.endsWith("_snapshot"));
    expect(snapshot?.geniffy_memory_id).not.toBeNull();
  }, 600_000);

  it("T4: Geniffy failure marks the event failed with request id; retry then succeeds without duplicate writes", async () => {
    const shopId = await setupGateShop("retry", false);
    await getDb().execute({
      sql: "INSERT INTO drafts (id, shop_id, customer_id, message, items_json, total_paise, status, created_at) VALUES ('draft_gate_2', ?, 'C001', 'same as last time', '[]', 0, 'open', ?)",
      args: [shopId, new Date().toISOString()],
    });
    const ctx = { params: Promise.resolve({ id: "draft_gate_2" }) };
    const successesBefore = hoisted.rememberSuccesses.filter((s) => s.shopId === shopId).length;

    const confirmed = await confirmHandler(
      authedAs(shopId, "http://localhost/api/drafts/draft_gate_2/confirm", postJson({ items: [{ productId: "P001", quantity: 1 }] })),
      ctx,
    );
    expect(confirmed.status).toBe(200);
    const { memoryEventId } = (await confirmed.json()) as { memoryEventId: string };

    hoisted.failNextRemember = true;
    await runAfterCallbacks();

    const failedRows = await query<{ status: string; request_id: string | null }>(
      "SELECT status, request_id FROM memory_events WHERE shop_id = ? AND id = ?",
      [shopId, memoryEventId],
    );
    expect(failedRows[0]?.status).toBe("failed");
    expect(failedRows[0]?.request_id).toBe("req-fail-1");

    const retried = await retryHandler(
      authedAs(shopId, `http://localhost/api/memory-events/${memoryEventId}/retry`, { method: "POST" }),
      { params: Promise.resolve({ id: memoryEventId }) },
    );
    expect(retried.status).toBe(200);
    expect(((await retried.json()) as MemoryEvent).status).toBe("pending");

    await runAfterCallbacks();

    const readyRows = await query<{ status: string; geniffy_source_id: string | null }>(
      "SELECT status, geniffy_source_id FROM memory_events WHERE shop_id = ? AND id = ?",
      [shopId, memoryEventId],
    );
    expect(readyRows[0]?.status).toBe("ready");
    expect(readyRows[0]?.geniffy_source_id).toBeTruthy();

    const successesAfter = hoisted.rememberSuccesses.filter((s) => s.shopId === shopId).length;
    // Exactly two successful remembers for this shop: the snapshot (first-save
    // path during the failed run) and the retried order save. The failed
    // attempt never reached Geniffy, so nothing was written twice.
    expect(successesAfter - successesBefore).toBe(2);

    const viaGet = await memoryEventHandler(
      authedAs(shopId, `http://localhost/api/memory-events/${memoryEventId}`),
      { params: Promise.resolve({ id: memoryEventId }) },
    );
    expect(((await viaGet.json()) as MemoryEvent).status).toBe("ready");
  }, 600_000);
});
