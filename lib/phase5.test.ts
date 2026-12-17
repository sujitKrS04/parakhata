/**
 * Phase 5 tests: Part 0 due-mismatch warnings, T9 repeat orders, T10
 * reminder/daily, promises saved to memory, forget-then-empty, cross-shop
 * 404s. Real Geniffy (throwaway gate shops + seeded S001 spaces read-only),
 * throwaway local Turso file DB, Groq stubbed at fetch, after() captured.
 */
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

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
import { POST as promisesHandler } from "../app/api/promises/route";
import { GET as dailyHandler } from "../app/api/daily/route";
import { POST as deliverHandler } from "../app/api/orders/[id]/deliver/route";
import { GET as reminderHandler } from "../app/api/customers/[id]/reminder/route";
import { GET as memoryHandler } from "../app/api/customers/[id]/memory/route";
import { POST as forgetHandler } from "../app/api/customers/[id]/forget/route";
import { getDb, query } from "./db";
import { contextFor, forgetShop, recall, remember, waitForSource } from "./memory";
import { createSessionValue, SESSION_COOKIE_NAME } from "./session";
import { runMigrations } from "../scripts/migrate";
import { seedDatabase } from "../scripts/seed";
import type {
  CreatePromiseResponse,
  DailyResponse,
  DeliverOrderResponse,
  DraftResponse,
  ReminderResponse,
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
process.env.TURSO_DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), "parakhata-phase5-")), "test.db")}`;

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

const defaultDraftJson = JSON.stringify({
  recalledItems: [
    { productId: "P001", quantity: 6 },
    { productId: "P002", quantity: 3 },
    { productId: "P003", quantity: 2 },
  ],
  changes: [],
  clarification: null,
});
let modelResponder: () => Response = () =>
  new Response(JSON.stringify({ choices: [{ message: { content: defaultDraftJson } }] }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

const realFetch = globalThis.fetch;
const runId = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const gateShops: string[] = [];

async function setupGateShop(suffix: string, withOrder: boolean): Promise<string> {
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
    ["P006", "Paneer", "500 g", 11000],
  ] as const) {
    await db.execute({
      sql: "INSERT INTO products (shop_id, id, name, pack_size, price_paise) VALUES (?, ?, ?, ?, ?)",
      args: [shopId, id, name, pack, price],
    });
  }
  await db.execute({
    sql: "INSERT INTO customers (shop_id, id, name, phone, created_at) VALUES (?, 'C001', 'Gate Payer', '9000000003', ?)",
    args: [shopId, now],
  });
  if (withOrder) {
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

async function rememberAndWait(shopId: string, text: string): Promise<void> {
  const saved = await remember(shopId, "C001", text);
  await waitForSource(shopId, "C001", saved.sourceId, { timeoutMs: 180_000 });
}

/** Episodes/facts for later items can lag learning; wait until recall+context surface them. */
async function waitRecallable(shopId: string): Promise<void> {
  const deadline = Date.now() + 480_000;
  for (;;) {
    const [r, ctx] = await Promise.all([
      recall(shopId, "C001", "What did Gate Payer order last time?"),
      contextFor(shopId, "C001", "What was Gate Payer's most recent confirmed order, with every item and quantity?"),
    ]);
    const combined = `${r.text ?? ""}\n${ctx.text}`.toLowerCase();
    if (combined.includes("atta") && combined.includes("mustard")) return;
    if (Date.now() > deadline) throw new Error("gate memory never became recallable (atta/mustard missing)");
    await sleep(10_000);
  }
}

beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("api.groq.com")) return modelResponder();
    return realFetch(input, init);
  });
}, 300_000);

beforeEach(() => {
  modelResponder = () =>
    new Response(JSON.stringify({ choices: [{ message: { content: defaultDraftJson } }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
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

describe("Part 0: due mismatch warns, never blocks", () => {
  it("stale recalled due gives a warning and an unblocked draft", async () => {
    const shopId = await setupGateShop("stale", true);
    await rememberAndWait(
      shopId,
      "On 2026-12-09, customer Gate Payer (C001) ordered 6 kg Basmati Rice, 3 kg Wheat Atta, 2 L Mustard Oil. Total Rs 900, paid Rs 450, due Rs 450.",
    );
    await rememberAndWait(
      shopId,
      `As of ${todayLocal()}, customer Gate Payer (C001) owes Rs 999.`,
    );
    await waitRecallable(shopId);

    const res = await draftsHandler(
      authedAs(shopId, "http://localhost/api/drafts", postJson({ customerId: "C001", message: "same as last time" })),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as DraftResponse;
    expect(body.recall.status).toBe("found");
    expect(body.warnings).toEqual([
      "Memory says Rs 999 due; your ledger says Rs 450. The ledger figure is used.",
    ]);
    expect(body.draft?.clarification).toBeUndefined();
    expect(body.draft?.items).toHaveLength(3);
    expect(body.ledger.duePaise).toBe(45000);
  }, 600_000);

  it("a recalled item missing from memory still clarifies with no items", async () => {
    const shopId = await setupGateShop("missing", true);
    await rememberAndWait(
      shopId,
      "On 2026-12-09, customer Gate Payer (C001) ordered 6 kg Basmati Rice, 3 kg Wheat Atta, 2 L Mustard Oil. Total Rs 900, paid Rs 450, due Rs 450.",
    );
    modelResponder = () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  recalledItems: [
                    { productId: "P001", quantity: 6 },
                    { productId: "P006", quantity: 1 },
                  ],
                  changes: [],
                  clarification: null,
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    const res = await draftsHandler(
      authedAs(shopId, "http://localhost/api/drafts", postJson({ customerId: "C001", message: "same as last time" })),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as DraftResponse;
    expect(body.draft?.clarification).toBeTruthy();
    expect(body.draft?.items).toEqual([]);
  }, 600_000);
});

describe("T9: repeat orders for Rahul (S001 seeded memory)", () => {
  it("same as last time -> rice 6, atta 3, oil 2; plus 2 kg atta -> atta 5", async () => {
    const first = await draftsHandler(
      authedAs("S001", "http://localhost/api/drafts", postJson({ customerId: "C001", message: "same as last time" })),
    );
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as DraftResponse;
    const firstById = new Map((firstBody.draft?.items ?? []).map((i) => [i.productId, i.quantity]));
    expect(firstById.get("P001")).toBe(6);
    expect(firstById.get("P002")).toBe(3);
    expect(firstById.get("P003")).toBe(2);

    modelResponder = () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  recalledItems: [
                    { productId: "P001", quantity: 6 },
                    { productId: "P002", quantity: 3 },
                    { productId: "P003", quantity: 2 },
                  ],
                  changes: [{ productId: "P002", quantity: 2, operation: "add" }],
                  clarification: null,
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    const second = await draftsHandler(
      authedAs(
        "S001",
        "http://localhost/api/drafts",
        postJson({ customerId: "C001", message: "same as last week, plus 2 kg atta" }),
      ),
    );
    expect(second.status).toBe(200);
    const secondBody = (await second.json()) as DraftResponse;
    const secondById = new Map((secondBody.draft?.items ?? []).map((i) => [i.productId, i.quantity]));
    expect(secondById.get("P001")).toBe(6);
    expect(secondById.get("P002")).toBe(5);
    expect(secondById.get("P003")).toBe(2);
  }, 600_000);
});

describe("T10: reminder and daily", () => {
  it("reminder text contains the exact ledger due", async () => {
    modelResponder = () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "Hello Rahul, Rs 450 is due. Please pay soon. Dhonnobad!" } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    const res = await reminderHandler(authedAs("S001", "http://localhost/api/customers/C001/reminder"), {
      params: Promise.resolve({ id: "C001" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as ReminderResponse;
    expect(body.text).toContain("Rs 450");
    expect(body.amountPaise).toBe(45000);
  }, 300_000);

  it("wrong amount from the model falls back to the fixed template with the ledger due", async () => {
    modelResponder = () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "Hello Rahul, Rs 999 is due. Dhonnobad!" } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    const res = await reminderHandler(authedAs("S001", "http://localhost/api/customers/C001/reminder"), {
      params: Promise.resolve({ id: "C001" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as ReminderResponse;
    expect(body.text).toContain("Rs 450");
    expect(body.text).not.toContain("999");
  }, 300_000);

  it("Groq 429 returns the shared error shape with the request id", async () => {
    modelResponder = () =>
      new Response(JSON.stringify({ error: { message: "rate limited" } }), {
        status: 429,
        headers: { "content-type": "application/json", "x-request-id": "req-groq-429" },
      });
    const res = await reminderHandler(authedAs("S001", "http://localhost/api/customers/C001/reminder"), {
      params: Promise.resolve({ id: "C001" }),
    });
    expect(res.status).toBe(429);
    const body = (await res.json()) as { error: { code: string; requestId?: string } };
    expect(body.error.code).toBe("model_rate_limited");
    expect(body.error.requestId).toBe("req-groq-429");
  }, 300_000);

  it("daily lists Amit delivery and Rahul collection; deliver marks it delivered", async () => {
    const before = (await (
      await dailyHandler(authedAs("S001", "http://localhost/api/daily"))
    ).json()) as DailyResponse;
    expect(before.deliveries.some((d) => d.orderId === "ord_seed_amit_1")).toBe(true);
    expect(before.collections.some((c) => c.customerId === "C001" && c.duePaise === 45000)).toBe(true);

    const delivered = await deliverHandler(
      authedAs("S001", "http://localhost/api/orders/ord_seed_amit_1/deliver", { method: "POST" }),
      { params: Promise.resolve({ id: "ord_seed_amit_1" }) },
    );
    expect(delivered.status).toBe(200);
    const deliveredBody = (await delivered.json()) as DeliverOrderResponse;
    expect(deliveredBody.status).toBe("delivered");

    const after = (await (
      await dailyHandler(authedAs("S001", "http://localhost/api/daily"))
    ).json()) as DailyResponse;
    expect(after.deliveries.some((d) => d.orderId === "ord_seed_amit_1")).toBe(false);
  }, 300_000);
});

describe("promises, memory view, forget", () => {
  it("promise is saved to memory and appears in daily promisesDue", async () => {
    const shopId = await setupGateShop("promise", true);
    const today = todayLocal();
    const res = await promisesHandler(
      authedAs(
        shopId,
        "http://localhost/api/promises",
        postJson({ customerId: "C001", kind: "payment", amountPaise: 20000, dueDate: today }),
      ),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as CreatePromiseResponse;
    expect(body.promise.kind).toBe("payment");
    expect(body.promise.amountPaise).toBe(20000);

    await runAfterCallbacks();
    const events = await query<{ status: string }>(
      "SELECT status FROM memory_events WHERE shop_id = ? AND id = ?",
      [shopId, `mem_${body.promise.id}_promise`],
    );
    expect(events[0]?.status).toBe("ready");

    const daily = (await (
      await dailyHandler(authedAs(shopId, "http://localhost/api/daily"))
    ).json()) as DailyResponse;
    expect(daily.promisesDue.some((p) => p.id === body.promise.id)).toBe(true);

    const deadline = Date.now() + 180_000;
    for (;;) {
      const recalled = await recall(shopId, "C001", "What did Gate Payer promise to pay?");
      if ((recalled.text ?? "").includes("pay Rs 200")) break;
      if (Date.now() > deadline) throw new Error("promise never appeared in recall");
      await sleep(5000);
    }
  }, 600_000);

  it("promise idempotency: repeated key returns the original promise and creates nothing new", async () => {
    const shopId = await setupGateShop("promdup", false);
    const payload = {
      customerId: "C001",
      kind: "payment",
      amountPaise: 10000,
      dueDate: todayLocal(),
      idempotencyKey: "prom-dup-1",
    };
    const first = await promisesHandler(
      authedAs(shopId, "http://localhost/api/promises", postJson(payload)),
    );
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as CreatePromiseResponse;
    expect(firstBody.memoryEventId).toBe(`mem_${firstBody.promise.id}_promise`);

    const second = await promisesHandler(
      authedAs(shopId, "http://localhost/api/promises", postJson(payload)),
    );
    expect(second.status).toBe(200);
    const secondBody = (await second.json()) as CreatePromiseResponse;
    expect(secondBody.promise.id).toBe(firstBody.promise.id);
    expect(secondBody.memoryEventId).toBe(firstBody.memoryEventId);

    const rows = await query<{ n: number }>(
      "SELECT COUNT(*) AS n FROM promises WHERE shop_id = ? AND idempotency_key = 'prom-dup-1'",
      [shopId],
    );
    expect(Number(rows[0]?.n)).toBe(1);
  }, 300_000);

  it("memory view for Rahul returns real recalled text", async () => {
    const res = await memoryHandler(authedAs("S001", "http://localhost/api/customers/C001/memory"), {
      params: Promise.resolve({ id: "C001" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { text: string; empty: boolean; memories: unknown[] };
    expect(body.empty).toBe(false);
    expect(body.text.toLowerCase()).toContain("rice");
    expect(body.memories.length).toBeGreaterThan(0);
  }, 300_000);

  it("forget clears memory and events but keeps the ledger; next draft is empty", async () => {
    const shopId = await setupGateShop("forget", true);
    await rememberAndWait(
      shopId,
      "On 2026-12-09, customer Gate Payer (C001) ordered 6 kg Basmati Rice. Total Rs 900, paid Rs 450, due Rs 450.",
    );
    await getDb().execute({
      sql: "INSERT INTO memory_events (id, shop_id, customer_id, order_id, status, attempts, created_at, updated_at) VALUES ('mem_gate_forget_row', ?, 'C001', NULL, 'ready', 1, ?, ?)",
      args: [shopId, new Date().toISOString(), new Date().toISOString()],
    });

    const res = await forgetHandler(
      authedAs(shopId, "http://localhost/api/customers/C001/forget", { method: "POST" }),
      { params: Promise.resolve({ id: "C001" }) },
    );
    expect(res.status).toBe(200);

    const eventRows = await query<{ n: number }>(
      "SELECT COUNT(*) AS n FROM memory_events WHERE shop_id = ? AND customer_id = 'C001'",
      [shopId],
    );
    expect(Number(eventRows[0]?.n)).toBe(0);
    const orderRows = await query<{ n: number }>(
      "SELECT COUNT(*) AS n FROM orders WHERE shop_id = ? AND customer_id = 'C001'",
      [shopId],
    );
    expect(Number(orderRows[0]?.n)).toBe(1);

    const draftRes = await draftsHandler(
      authedAs(shopId, "http://localhost/api/drafts", postJson({ customerId: "C001", message: "same as last time" })),
    );
    expect(draftRes.status).toBe(200);
    const draftBody = (await draftRes.json()) as DraftResponse;
    expect(draftBody.recall.status).toBe("empty");
    expect(draftBody.draft).toBeUndefined();
    expect(draftBody.ledger.duePaise).toBe(45000);
  }, 600_000);

  it("cross-shop requests on every new route return 404", async () => {
    const asS002 = (url: string, init: NextInit = {}) => authedAs("S002", url, init);

    const promiseRes = await promisesHandler(
      asS002("http://localhost/api/promises", postJson({ customerId: "C001", kind: "payment", amountPaise: 100, dueDate: "2026-12-17" })),
    );
    expect(promiseRes.status).toBe(404);

    const reminderRes = await reminderHandler(asS002("http://localhost/api/customers/C001/reminder"), {
      params: Promise.resolve({ id: "C001" }),
    });
    expect(reminderRes.status).toBe(404);

    const deliverRes = await deliverHandler(
      asS002("http://localhost/api/orders/ord_seed_rahul_1/deliver", { method: "POST" }),
      { params: Promise.resolve({ id: "ord_seed_rahul_1" }) },
    );
    expect(deliverRes.status).toBe(404);

    const memoryRes = await memoryHandler(asS002("http://localhost/api/customers/C001/memory"), {
      params: Promise.resolve({ id: "C001" }),
    });
    expect(memoryRes.status).toBe(404);

    const forgetRes = await forgetHandler(
      asS002("http://localhost/api/customers/C001/forget", { method: "POST" }),
      { params: Promise.resolve({ id: "C001" }) },
    );
    expect(forgetRes.status).toBe(404);

    const daily = (await (await dailyHandler(asS002("http://localhost/api/daily"))).json()) as DailyResponse;
    expect(daily.collections.some((c) => c.customerId === "C001")).toBe(false);
  }, 300_000);
});
