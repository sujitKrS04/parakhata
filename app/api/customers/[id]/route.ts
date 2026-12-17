/**
 * Real customer profile (Phase 2A): balance, ledger, orders and payments
 * from Turso for the session shop only. Promises and memoryEvents are
 * returned as empty arrays until Phases 3/4 fill them. A customer that
 * belongs to another shop (or does not exist) returns 404, never 403.
 */
import { NextResponse, type NextRequest } from "next/server";
import { balanceFor, ledgerFor } from "@/lib/calculations";
import { query } from "@/lib/db";
import { errorResponse, notFound } from "@/lib/http";
import { getSessionShop } from "@/lib/session";
import type { CustomerProfile, Order, Payment } from "@/lib/types";

interface CustomerRow {
  id: string;
  name: string;
  phone: string | null;
}

interface OrderRow {
  id: string;
  order_date: string;
  total_paise: number;
  delivery_date: string | null;
}

interface OrderItemRow {
  order_id: string;
  product_id: string;
  name: string;
  quantity: number;
  unit: string;
  unit_price_paise: number;
  line_total_paise: number;
}

interface PaymentRow {
  id: string;
  order_id: string | null;
  amount_paise: number;
  method: string | null;
  idempotency_key: string;
  paid_date: string;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;

  const { id } = await context.params;

  try {
    const customers = await query<CustomerRow>(
      "SELECT id, name, phone FROM customers WHERE shop_id = ? AND id = ? LIMIT 1",
      [shopId, id],
    );
    const customer = customers[0];
    if (!customer) return notFound("Customer not found");

    const [balance, ledger, orderRows, itemRows, paymentRows] = await Promise.all([
      balanceFor(shopId, id),
      ledgerFor(shopId, id),
      query<OrderRow>(
        "SELECT id, order_date, total_paise, delivery_date FROM orders WHERE shop_id = ? AND customer_id = ? ORDER BY order_date DESC, id DESC",
        [shopId, id],
      ),
      query<OrderItemRow>(
        `SELECT oi.order_id, oi.product_id, oi.name, oi.quantity, oi.unit, oi.unit_price_paise, oi.line_total_paise
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id AND o.shop_id = oi.shop_id
         WHERE oi.shop_id = ? AND o.customer_id = ?`,
        [shopId, id],
      ),
      query<PaymentRow>(
        "SELECT id, order_id, amount_paise, method, idempotency_key, paid_date FROM payments WHERE shop_id = ? AND customer_id = ? ORDER BY paid_date DESC, id DESC",
        [shopId, id],
      ),
    ]);

    const paidByOrder = new Map<string, number>();
    for (const p of paymentRows) {
      if (p.order_id) {
        paidByOrder.set(p.order_id, (paidByOrder.get(p.order_id) ?? 0) + Number(p.amount_paise));
      }
    }

    const orders: Order[] = orderRows.map((o) => {
      const totalPaise = Number(o.total_paise);
      const paidPaise = paidByOrder.get(o.id) ?? 0;
      return {
        id: o.id,
        customerId: id,
        date: o.order_date,
        items: itemRows
          .filter((i) => i.order_id === o.id)
          .map((i) => ({
            productId: i.product_id,
            name: i.name,
            quantity: Number(i.quantity),
            unit: i.unit,
            unitPricePaise: Number(i.unit_price_paise),
            lineTotalPaise: Number(i.line_total_paise),
          })),
        totalPaise,
        paidPaise,
        duePaise: totalPaise - paidPaise,
        deliveryDate: o.delivery_date,
      };
    });

    const payments: Payment[] = paymentRows.map((p) => ({
      id: p.id,
      customerId: id,
      orderId: p.order_id,
      amountPaise: Number(p.amount_paise),
      method: p.method ?? undefined,
      idempotencyKey: p.idempotency_key,
      date: p.paid_date,
    }));

    const body: CustomerProfile = {
      customer: {
        id: customer.id,
        name: customer.name,
        phone: customer.phone ?? undefined,
      },
      balance,
      ledger,
      orders,
      payments,
      promises: [],
      memoryEvents: [],
    };
    return NextResponse.json(body);
  } catch (err) {
    console.error(
      `[customer profile] failed shop=${shopId} customer=${id}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return errorResponse("server_error", "Could not load this customer", 500);
  }
}
