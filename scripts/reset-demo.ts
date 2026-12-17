/**
 * Reset the demo shop (S001) to its seeded state: clears its orders,
 * payments, promises, drafts, memory_events and audit rows, re-runs the
 * DB seed, forgets C001-C004 Geniffy spaces and re-runs the memory seed.
 * Refuses production and any non-demo shop. Shop S002 is left alone.
 * Usage: npm run demo:reset [-- --force]
 */
import { existsSync, readFileSync } from "node:fs";
import { balanceFor } from "../lib/calculations";
import { closeDb, getDb, query } from "../lib/db";
import { runSeedMemory } from "./seed-memory";
import { seedDatabase, seedDemoShopId } from "./seed";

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

const DEMO_SHOP_ID = "S001";
const DEMO_CUSTOMER_IDS = ["C001", "C002", "C003", "C004"] as const;

async function main(): Promise<void> {
  if (!process.env.GENIFFY_API_KEY) {
    throw new Error("GENIFFY_API_KEY is not set (process env, .env.local and .env checked)");
  }
  const shopId = seedDemoShopId();
  if (shopId !== DEMO_SHOP_ID) {
    throw new Error(
      `Refusing to reset non-demo shop "${shopId}". demo:reset only operates on ${DEMO_SHOP_ID}.`,
    );
  }

  console.log(`resetting demo shop ${shopId}...`);
  const db = getDb();
  // FK-safe order: children first. All deletes scoped to the demo shop only.
  for (const table of ["order_items", "payments", "memory_events", "orders", "promises", "drafts", "audit_log"]) {
    const result = await db.execute({
      sql: `DELETE FROM ${table} WHERE shop_id = ?`,
      args: [shopId],
    });
    console.log(`cleared ${table}: ${result.rowsAffected} rows`);
  }

  const summary = await seedDatabase();
  console.log(
    `reseeded DB: shop ${summary.demoShopId}, customers ${summary.demoCustomerIds.join(", ")}`,
  );

  // Forgets C001-C004 spaces, rewrites memory facts + snapshots, verifies Rahul.
  await runSeedMemory(shopId);

  const balance = await balanceFor(shopId, "C001");
  console.log(
    `final Rahul due check: orders Rs ${balance.totalOrdersPaise / 100}, paid Rs ${balance.totalPaymentsPaise / 100}, due Rs ${balance.duePaise / 100}`,
  );
  if (balance.duePaise !== 45000) {
    throw new Error(`Rahul due after reset is Rs ${balance.duePaise / 100}, expected Rs 450`);
  }

  const snapshots = await query<{ customer_id: string; status: string; geniffy_memory_id: number | null }>(
    `SELECT customer_id, status, geniffy_memory_id FROM memory_events
     WHERE shop_id = ? AND id LIKE 'mem_seed_%_snapshot' ORDER BY customer_id`,
    [shopId],
  );
  for (const customerId of DEMO_CUSTOMER_IDS) {
    const row = snapshots.find((s) => s.customer_id === customerId);
    if (!row || row.status !== "ready" || row.geniffy_memory_id === null) {
      throw new Error(`reset incomplete: ${customerId} has no ready snapshot with a memory id`);
    }
    console.log(`${customerId}: ready snapshot memoryId=${row.geniffy_memory_id}`);
  }
  console.log("demo reset complete: Rahul back to Rs 450 due, all demo snapshots ready.");
}

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === new URL(`file://${process.argv[1].replaceAll("\\", "/")}`).href;

if (isMain) {
  const force = process.argv.includes("--force");
  if (process.env.NODE_ENV === "production" && !force) {
    console.error("Refusing to reset demo data in production without --force.");
    process.exit(1);
  }
  main()
    .then(async () => {
      await closeDb();
    })
    .catch(async (err: unknown) => {
      console.error(`demo reset failed: ${err instanceof Error ? err.message : String(err)}`);
      await closeDb().catch(() => undefined);
      process.exit(1);
    });
}
