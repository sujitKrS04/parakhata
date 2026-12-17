/**
 * Apply db/schema.sql. Usage: npm run db:migrate
 * Uses TURSO_DATABASE_URL when set, otherwise a local file DB (file:local.db).
 */
import { readFileSync } from "node:fs";
import { closeDb, getDb } from "../lib/db";

export async function runMigrations(): Promise<void> {
  const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");
  await getDb().executeMultiple(schema);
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
