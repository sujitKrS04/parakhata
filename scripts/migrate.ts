/**
 * Apply db/schema.sql. Usage: npm run db:migrate
 * Uses TURSO_DATABASE_URL when set, otherwise a local file DB (file:local.db).
 */
import { readFileSync } from "node:fs";
import { closeDb, getDb, query } from "../lib/db";

/** Add a column to an existing table when it is missing (idempotent). */
async function ensureColumn(table: string, column: string, ddl: string): Promise<void> {
  const cols = await query<{ name: string }>(`PRAGMA table_info(${table})`);
  if (!cols.some((c) => c.name === column)) {
    await getDb().execute(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  }
}

export async function runMigrations(): Promise<void> {
  const rawSchema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");
  // The promises idempotency index is created below, after ensureColumn adds
  // the column on existing DBs; skip its line in the bulk schema run.
  const schema = rawSchema.replace(
    /^CREATE UNIQUE INDEX IF NOT EXISTS idx_promises_idempotency_key.*$/m,
    "",
  );
  await getDb().executeMultiple(schema);
  // Columns added after tables already exist in deployed DBs.
  await ensureColumn(
    "orders",
    "status",
    "status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'delivered'))",
  );
  await ensureColumn("orders", "delivered_at", "delivered_at TEXT");
  await ensureColumn(
    "promises",
    "kind",
    "kind TEXT NOT NULL DEFAULT 'payment' CHECK (kind IN ('delivery', 'payment'))",
  );
  await ensureColumn(
    "promises",
    "amount_paise",
    "amount_paise INTEGER CHECK (amount_paise IS NULL OR amount_paise > 0)",
  );
  await ensureColumn("promises", "order_id", "order_id TEXT REFERENCES orders(id)");
  await ensureColumn("promises", "idempotency_key", "idempotency_key TEXT");
  await getDb().executeMultiple(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_promises_idempotency_key ON promises(idempotency_key);",
  );
}

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === new URL(`file://${process.argv[1].replaceAll("\\", "/")}`).href;

if (isMain) {
  runMigrations()
    .then(async () => {
      console.log("migrations applied (db/schema.sql)");
      await closeDb();
    })
    .catch(async (err: unknown) => {
      console.error("migration failed:", err instanceof Error ? err.message : String(err));
      await closeDb().catch(() => undefined);
      process.exit(1);
    });
}
