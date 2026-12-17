/**
 * Seed Geniffy memory for the demo shop (S001) customers C001-C004 from the
 * seeded Turso history. All Geniffy calls go through lib/memory.ts.
 *
 * Per customer: forgetCustomer (their space only, never forgetShop), clear
 * that customer's seeded memory_events rows, then write one fact per order,
 * payment and promise plus one due snapshot. Each write is recorded in
 * memory_events and waited to ready; any failure marks the row failed with
 * the error and request id, then exits non-zero. Re-running never duplicates.
 *
 * This script only WRITES memory (seeding). It never reads Geniffy memory
 * back as a data source; verification at the end uses recall()+contextFor()
 * purely as a check and fails loudly if anything is missing.
 *
 * Usage: npm run db:seed-memory [-- --force]
 * Refuses to run when NODE_ENV=production unless --force is passed.
 */
import { existsSync, readFileSync } from "node:fs";
import { closeDb, getDb, query } from "../lib/db";
import { balanceFor } from "../lib/calculations";
import {
  contextFor,
  findMemory,
  forgetCustomer,
  recall,
  remember,
  waitForSource,
} from "../lib/memory";
import { seedDemoShopId } from "./seed";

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

const CUSTOMER_IDS = ["C001", "C002", "C003", "C004"] as const;

function todayLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function rs(paise: number): string {
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(paise);
  if (abs % 100 === 0) return `${sign}${abs / 100}`;
  return `${sign}${(abs / 100).toFixed(2)}`;
}

/** "6" x pack "1 kg" -> "6 kg"; "2" x "12 pcs" -> "24 pcs". */
function formatItemQuantity(quantity: number, unit: string): string {
  const match = unit.trim().match(/^([\d.]+)\s*(.+)$/);
  if (!match) return `${quantity} x ${unit}`;
  const total = quantity * Number(match[1]);
  const totalText = Number.isInteger(total) ? String(total) : total.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
  return `${totalText} ${match[2]}`;
}

function requestIdOf(err: unknown): string | null {
  const rid = (err as { requestId?: unknown } | null)?.requestId;
  return typeof rid === "string" && rid.length > 0 ? rid : null;
}

interface CustomerRow {
  id: string;
  name: string;
}

interface OrderRow {
  id: string;
  order_date: string;
  total_paise: number;
  delivery_date: string | null;
}

interface OrderItemRow {
  product_id: string;
  name: string;
  quantity: number;
  unit: string;
}

interface PaymentRow {
  id: string;
  order_id: string | null;
  amount_paise: number;
  paid_date: string;
}

interface PromiseRow {
  id: string;
  text: string;
  due_date: string;
  status: string;
}

async function markFailed(eventId: string, message: string, requestId: string | null): Promise<void> {
  await getDb().execute({
    sql: "UPDATE memory_events SET status = 'failed', last_error = ?, request_id = ?, updated_at = ? WHERE id = ?",
    args: [message, requestId, new Date().toISOString(), eventId],
  });
}

async function recordWrite(args: {
  shopId: string;
  customerId: string;
  eventId: string;
  orderId: string | null;
  text: string;
  isSnapshot?: boolean;
  snapshotDueRupees?: string;
  today?: string;
}): Promise<{ sourceId: string; memoryId: number | null }> {
  const { shopId, customerId, eventId, orderId, text } = args;
  const now = new Date().toISOString();
  await getDb().execute({
    sql: `INSERT INTO memory_events (id, shop_id, customer_id, order_id, status, attempts, created_at, updated_at)
          VALUES (?, ?, ?, ?, 'pending', 1, ?, ?)`,
    args: [eventId, shopId, customerId, orderId, now, now],
  });

  let markedFailed = false;
  try {
    const saved = await remember(shopId, customerId, text);
    await getDb().execute({
      sql: "UPDATE memory_events SET geniffy_source_id = ?, updated_at = ? WHERE id = ?",
      args: [saved.sourceId, new Date().toISOString(), eventId],
    });

    const status = await waitForSource(shopId, customerId, saved.sourceId, {
      timeoutMs: 180_000,
    });
    if (status !== "learned") {
      await markFailed(eventId, `Geniffy source status: ${status}`, null);
      markedFailed = true;
      throw new Error(`seed-memory: write ${eventId} ended with source status ${status}`);
    }

    let memoryId: number | null = null;
    if (args.isSnapshot) {
      // Geniffy learns "owes Rs X as of <date>" as "owed Rs X as of <date>", and
      // order facts can tie on token score. Try phrasings until the found
      // memory's source is this snapshot's source; keep the first hit as fallback.
      const queries = [
        `owed Rs ${args.snapshotDueRupees} as of ${args.today}`,
        `owes Rs ${args.snapshotDueRupees} as of ${args.today}`,
        `${customerId} owes Rs ${args.snapshotDueRupees}`,
      ];
      let fallback: Awaited<ReturnType<typeof findMemory>> = null;
      for (const q of queries) {
        const found = await findMemory(shopId, customerId, q);
        if (!found) continue;
        fallback ??= found;
        if (found.sourceId === saved.sourceId) {
          fallback = found;
          break;
        }
      }
      if (fallback) {
        memoryId = fallback.memoryId;
        if (fallback.sourceId !== saved.sourceId) {
          console.warn(
            `WARN snapshot ${eventId}: findMemory source ${fallback.sourceId ?? "?"} != snapshot source ${saved.sourceId}; storing found memory id ${fallback.memoryId}`,
          );
        }
      } else {
        console.warn(`WARN snapshot ${eventId}: findMemory found no memory; geniffy_memory_id left null`);
      }
    }

    await getDb().execute({
      sql: "UPDATE memory_events SET status = 'ready', geniffy_memory_id = ?, updated_at = ? WHERE id = ?",
      args: [memoryId, new Date().toISOString(), eventId],
    });
    return { sourceId: saved.sourceId, memoryId };
  } catch (err) {
    if (!markedFailed) {
      const message = err instanceof Error ? err.message : String(err);
      await markFailed(eventId, message, requestIdOf(err)).catch(() => undefined);
    }
    throw err;
  }
}

async function seedCustomer(shopId: string, customerId: string, today: string): Promise<number> {
  const customerRows = await query<CustomerRow>(
    "SELECT id, name FROM customers WHERE shop_id = ? AND id = ? LIMIT 1",
    [shopId, customerId],
  );
  const customer = customerRows[0];
  if (!customer) {
    throw new Error(`seed-memory: customer ${customerId} not found in shop ${shopId}; run db:seed first`);
  }
  const name = customer.name;

  const orders = await query<OrderRow>(
    "SELECT id, order_date, total_paise, delivery_date FROM orders WHERE shop_id = ? AND customer_id = ? ORDER BY order_date, id",
    [shopId, customerId],
  );
  const payments = await query<PaymentRow>(
    "SELECT id, order_id, amount_paise, paid_date FROM payments WHERE shop_id = ? AND customer_id = ? ORDER BY paid_date, id",
    [shopId, customerId],
  );
  const promises = await query<PromiseRow>(
    "SELECT id, text, due_date, status FROM promises WHERE shop_id = ? AND customer_id = ? ORDER BY due_date, id",
    [shopId, customerId],
  );

  const paidByOrder = new Map<string, number>();
  for (const p of payments) {
    if (p.order_id) paidByOrder.set(p.order_id, (paidByOrder.get(p.order_id) ?? 0) + Number(p.amount_paise));
  }

  // Forget only this customer's space, then clear its seeded rows (re-run safe).
  await forgetCustomer(shopId, customerId);
  const cleared = await getDb().execute({
    sql: "DELETE FROM memory_events WHERE shop_id = ? AND customer_id = ? AND id LIKE 'mem_seed_%'",
    args: [shopId, customerId],
  });
  console.log(
    `${customerId} ${name}: space forgotten, cleared ${cleared.rowsAffected} seeded memory_events rows`,
  );

  let writes = 0;
  for (const order of orders) {
    const items = await query<OrderItemRow>(
      "SELECT product_id, name, quantity, unit FROM order_items WHERE shop_id = ? AND order_id = ? ORDER BY id",
      [shopId, order.id],
    );
    const totalPaise = Number(order.total_paise);
    const paidPaise = paidByOrder.get(order.id) ?? 0;
    const itemsText = items
      .map((i) => `${formatItemQuantity(Number(i.quantity), i.unit)} ${i.name}`)
      .join(", ");
    const text =
      `On ${order.order_date}, customer ${name} (${customerId}) ordered ${itemsText}. ` +
      `Total Rs ${rs(totalPaise)}, paid Rs ${rs(paidPaise)}, due Rs ${rs(totalPaise - paidPaise)}.` +
      (order.delivery_date ? ` Delivery promised ${order.delivery_date}.` : "");
    await recordWrite({
      shopId,
      customerId,
      eventId: `mem_seed_${customerId}_${order.id}`,
      orderId: order.id,
      text,
    });
    writes += 1;
    console.log(`  wrote order ${order.id}: ${text}`);
  }

  for (const payment of payments) {
    const text =
      `On ${payment.paid_date}, customer ${name} (${customerId}) paid Rs ${rs(Number(payment.amount_paise))}` +
      (payment.order_id ? ` toward order ${payment.order_id}` : "") +
      ".";
    await recordWrite({
      shopId,
      customerId,
      eventId: `mem_seed_${customerId}_${payment.id}`,
      orderId: payment.order_id,
      text,
    });
    writes += 1;
    console.log(`  wrote payment ${payment.id}: ${text}`);
  }

  for (const promise of promises) {
    const text =
      `Customer ${name} (${customerId}) has a promise due ${promise.due_date}: ${promise.text}` +
      (promise.status !== "open" ? ` Status: ${promise.status}.` : ".");
    await recordWrite({
      shopId,
      customerId,
      eventId: `mem_seed_${customerId}_${promise.id}`,
      orderId: null,
      text,
    });
    writes += 1;
    console.log(`  wrote promise ${promise.id}: ${text}`);
  }

  const balance = await balanceFor(shopId, customerId);
  const dueRupees = rs(balance.duePaise);
  const snapshotText = `As of ${today}, customer ${name} (${customerId}) owes Rs ${dueRupees}.`;
  const snapshot = await recordWrite({
    shopId,
    customerId,
    eventId: `mem_seed_${customerId}_snapshot`,
    orderId: null,
    text: snapshotText,
    isSnapshot: true,
    snapshotDueRupees: dueRupees,
    today,
  });
  writes += 1;
  console.log(
    `  wrote snapshot: ${snapshotText} (source=${snapshot.sourceId}, memoryId=${snapshot.memoryId ?? "null"})`,
  );

  return writes;
}

async function verifyRahul(shopId: string): Promise<void> {
  const cue = "What was Rahul's last confirmed order, with every item and quantity, and how much does he still owe?";
  const recalled = await recall(shopId, "C001", cue);
  console.log(`VERIFY recall status=${recalled.status}${recalled.requestId ? ` requestId=${recalled.requestId}` : ""}`);
  console.log(`VERIFY recall text: ${recalled.text ?? "(none)"}`);

  const ctx = await contextFor(shopId, "C001", cue);
  console.log(`VERIFY contextFor empty=${ctx.empty}`);
  console.log(`VERIFY contextFor text: ${ctx.text}`);

  const combined = `${recalled.text ?? ""}\n${ctx.text}`.toLowerCase().replace(/\s+/g, " ");
  const required: Array<[string, string[]]> = [
    ["rice 6 kg", ["rice", "6 kg"]],
    ["atta 3 kg", ["atta", "3 kg"]],
    ["mustard oil 2 L", ["mustard", "2 l"]],
    ["due Rs 450", ["450"]],
  ];
  const missing = required
    .filter(([, tokens]) => !tokens.every((t) => combined.includes(t)))
    .map(([label]) => label);

  if (recalled.status !== "found" || ctx.empty || missing.length > 0) {
    throw new Error(
      `seed-memory verification FAILED for Rahul (C001): recall=${recalled.status} contextEmpty=${ctx.empty} missing=[${missing.join(", ")}]. ` +
        "Memory was not patched from the DB; fix the seed sentences or Geniffy learning and re-run.",
    );
  }
  console.log("VERIFY Rahul: rice 6 kg, atta 3 kg, mustard oil 2 L and due Rs 450 all present. PASS");
}

export async function runSeedMemory(shopId: string): Promise<void> {
  const today = todayLocal();
  console.log(`seed-memory for shop ${shopId}, customers ${CUSTOMER_IDS.join(", ")} (today ${today})`);

  let totalWrites = 0;
  for (const customerId of CUSTOMER_IDS) {
    totalWrites += await seedCustomer(shopId, customerId, today);
  }

  await verifyRahul(shopId);

  const rows = await query<{ customer_id: string; status: string; n: number }>(
    `SELECT customer_id, status, COUNT(*) AS n FROM memory_events
     WHERE shop_id = ? AND id LIKE 'mem_seed_%' GROUP BY customer_id, status ORDER BY customer_id, status`,
    [shopId],
  );
  console.log(`seeded memory_events by customer/status: ${JSON.stringify(rows)}`);
  console.log(`seed-memory complete: ${totalWrites} writes for shop ${shopId}`);
}

async function main(): Promise<void> {
  if (!process.env.GENIFFY_API_KEY) {
    throw new Error("GENIFFY_API_KEY is not set (process env, .env.local and .env checked)");
  }
  await runSeedMemory(seedDemoShopId());
}

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === new URL(`file://${process.argv[1].replaceAll("\\", "/")}`).href;

if (isMain) {
  const force = process.argv.includes("--force");
  if (process.env.NODE_ENV === "production" && !force) {
    console.error("Refusing to seed memory in production without --force.");
    process.exit(1);
  }
  main()
    .then(async () => {
      await closeDb();
    })
    .catch(async (err: unknown) => {
      console.error(`seed-memory failed: ${err instanceof Error ? err.message : String(err)}`);
      await closeDb().catch(() => undefined);
      process.exit(1);
    });
}
