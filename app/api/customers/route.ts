/** Real customers list (Phase 2A): session shop only, dues computed in SQL. */
import { NextResponse, type NextRequest } from "next/server";
import { query } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { getSessionShop } from "@/lib/session";
import type { CustomersResponse } from "@/lib/types";

interface CustomerRow {
  id: string;
  name: string;
  phone: string | null;
  total_orders: number | null;
  total_payments: number | null;
  last_order_date: string | null;
}

export async function GET(request: NextRequest) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;

  try {
    const rows = await query<CustomerRow>(
      `SELECT c.id, c.name, c.phone,
         (SELECT COALESCE(SUM(o.total_paise), 0) FROM orders o
           WHERE o.shop_id = c.shop_id AND o.customer_id = c.id) AS total_orders,
         (SELECT COALESCE(SUM(p.amount_paise), 0) FROM payments p
           WHERE p.shop_id = c.shop_id AND p.customer_id = c.id) AS total_payments,
         (SELECT MAX(o.order_date) FROM orders o
           WHERE o.shop_id = c.shop_id AND o.customer_id = c.id) AS last_order_date
       FROM customers c
       WHERE c.shop_id = ?
       ORDER BY c.id`,
      [shopId],
    );
    const body: CustomersResponse = {
      customers: rows.map((r) => ({
        id: r.id,
        name: r.name,
        phone: r.phone ?? undefined,
        duePaise: Number(r.total_orders ?? 0) - Number(r.total_payments ?? 0),
        lastOrderDate: r.last_order_date,
      })),
    };
    return NextResponse.json(body);
  } catch (err) {
    console.error(
      `[customers] failed shop=${shopId}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return errorResponse("server_error", "Could not load customers", 500);
  }
}
