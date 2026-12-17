/**
 * Money calculations. Balances are never stored: due is always
 * SUM(confirmed order totals) - SUM(payments), in integer paise.
 * Every query filters by shop_id (from the session) and customer_id.
 */
import { query } from "./db";
import type { CustomerBalance, LedgerRow } from "./types";

export function computeBalance(
  totalOrdersPaise: number,
  totalPaymentsPaise: number,
): CustomerBalance {
  return {
    totalOrdersPaise,
    totalPaymentsPaise,
    duePaise: totalOrdersPaise - totalPaymentsPaise,
  };
}

export async function balanceFor(
  shopId: string,
  customerId: string,
): Promise<CustomerBalance> {
  const orderRows = await query<{ total: number | null }>(
    "SELECT COALESCE(SUM(total_paise), 0) AS total FROM orders WHERE shop_id = ? AND customer_id = ?",
    [shopId, customerId],
  );
  const paymentRows = await query<{ total: number | null }>(
    "SELECT COALESCE(SUM(amount_paise), 0) AS total FROM payments WHERE shop_id = ? AND customer_id = ?",
    [shopId, customerId],
  );
  return computeBalance(Number(orderRows[0]?.total ?? 0), Number(paymentRows[0]?.total ?? 0));
}

export interface LedgerEntry {
  date: string;
  description: string;
  debitPaise: number;
  creditPaise: number;
  /** Same-day ordering: orders (0) before payments (1). */
  kindOrder?: number;
}

/** Pure: sort chronologically (orders before payments on the same day) and run the balance. */
export function buildLedger(entries: LedgerEntry[]): LedgerRow[] {
  const sorted = [...entries].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return (a.kindOrder ?? 0) - (b.kindOrder ?? 0);
  });
  let running = 0;
  return sorted.map((entry) => {
    running += entry.debitPaise - entry.creditPaise;
    return {
      date: entry.date,
      description: entry.description,
      debitPaise: entry.debitPaise,
      creditPaise: entry.creditPaise,
      runningBalancePaise: running,
    };
  });
}

export async function ledgerFor(shopId: string, customerId: string): Promise<LedgerRow[]> {
  const orders = await query<{ id: string; order_date: string; total_paise: number }>(
    "SELECT id, order_date, total_paise FROM orders WHERE shop_id = ? AND customer_id = ?",
    [shopId, customerId],
  );
  const payments = await query<{ id: string; paid_date: string; amount_paise: number }>(
    "SELECT id, paid_date, amount_paise FROM payments WHERE shop_id = ? AND customer_id = ?",
    [shopId, customerId],
  );

  const entries: LedgerEntry[] = [
    ...orders.map((o) => ({
      date: o.order_date,
      description: `Order ${o.id}`,
      debitPaise: Number(o.total_paise),
      creditPaise: 0,
      kindOrder: 0,
    })),
    ...payments.map((p) => ({
      date: p.paid_date,
      description: `Payment ${p.id}`,
      debitPaise: 0,
      creditPaise: Number(p.amount_paise),
      kindOrder: 1,
    })),
  ];
  return buildLedger(entries);
}
