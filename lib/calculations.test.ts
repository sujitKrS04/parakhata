/**
 * Phase 2A calculation tests: pure T5 numbers plus DB-backed balance checks
 * against a throwaway local libsql file. No network.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { balanceFor, buildLedger, computeBalance } from "./calculations";
import { getDb } from "./db";
import { runMigrations } from "../scripts/migrate";
import { seedDatabase, seedDemoShopId } from "../scripts/seed";

process.env.TURSO_DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), "parakhata-calc-")), "test.db")}`;

beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
}, 120_000);

describe("pure calculations (T5)", () => {
  it("Rs 900 order, Rs 450 paid => due Rs 450", () => {
    expect(computeBalance(90000, 45000)).toEqual({
      totalOrdersPaise: 90000,
      totalPaymentsPaise: 45000,
      duePaise: 45000,
    });
  });

  it("an extra Rs 200 payment => due Rs 250", () => {
    expect(computeBalance(90000, 45000 + 20000).duePaise).toBe(25000);
  });

  it("buildLedger runs the balance in date order, orders before payments same day", () => {
    const rows = buildLedger([
      { date: "2026-12-13", description: "Payment pay_1", debitPaise: 0, creditPaise: 45000, kindOrder: 1 },
      { date: "2026-12-13", description: "Order ord_1", debitPaise: 90000, creditPaise: 0, kindOrder: 0 },
    ]);
    expect(rows.map((r) => r.runningBalancePaise)).toEqual([90000, 45000]);
  });
});

describe("DB balances (T5)", () => {
  it("seeded Rahul: Rs 900 total, Rs 450 paid, Rs 450 due; extra Rs 200 => Rs 250", async () => {
    const shopId = seedDemoShopId();
    const before = await balanceFor(shopId, "C001");
    expect(before).toEqual({
      totalOrdersPaise: 90000,
      totalPaymentsPaise: 45000,
      duePaise: 45000,
    });

    await getDb().execute({
      sql: "INSERT INTO payments (id, shop_id, customer_id, order_id, amount_paise, method, idempotency_key, paid_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      args: [
        "pay_test_t5_extra",
        shopId,
        "C001",
        "ord_seed_rahul_1",
        20000,
        "cash",
        "test-t5-extra-payment",
        "2026-12-17",
        "2026-12-17T10:00:00.000Z",
      ],
    });

    const after = await balanceFor(shopId, "C001");
    expect(after.totalPaymentsPaise).toBe(65000);
    expect(after.duePaise).toBe(25000);
  });

  it("an unconfirmed draft row does not change the balance", async () => {
    const shopId = seedDemoShopId();
    const before = await balanceFor(shopId, "C002");
    await getDb().execute({
      sql: "INSERT INTO drafts (id, shop_id, customer_id, message, created_at) VALUES (?, ?, ?, ?, ?)",
      args: [
        "draft_test_1",
        shopId,
        "C002",
        "same as last time",
        "2026-12-17T10:00:00.000Z",
      ],
    });
    const after = await balanceFor(shopId, "C002");
    expect(after).toEqual(before);
  });
});
