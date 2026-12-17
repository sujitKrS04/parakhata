/**
 * Turso (libSQL) client. Server-only. With no TURSO_DATABASE_URL configured
 * it falls back to a local file database (file:local.db) for dev and tests.
 * Balances are never stored; money is always computed from orders/payments.
 */
import { createClient, type Client, type Transaction } from "@libsql/client";

let client: Client | null = null;

export function getDb(): Client {
  if (!client) {
    const url = process.env.TURSO_DATABASE_URL?.trim() || "file:local.db";
    const authToken = process.env.TURSO_AUTH_TOKEN?.trim() || undefined;
    client = createClient({ url, authToken });
  }
  return client;
}

export async function closeDb(): Promise<void> {
  if (client) {
    await client.close();
    client = null;
  }
}

export type DbValue = string | number | bigint | null | Uint8Array;

/** Run a SELECT and return typed rows. Every query must filter by shop_id. */
export async function query<T = Record<string, unknown>>(
  sql: string,
  params: DbValue[] = [],
): Promise<T[]> {
  const result = await getDb().execute({ sql, args: params });
  return result.rows as unknown as T[];
}

/** Run a write transaction. `fn` receives the transaction handle. */
export async function transaction<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  const tx = await getDb().transaction("write");
  try {
    const result = await fn(tx);
    await tx.commit();
    return result;
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}
