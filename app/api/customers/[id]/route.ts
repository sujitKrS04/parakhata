/**
 * Real customer profile (Phase 2A/4): balance, ledger, orders, payments,
 * promises and memoryEvents from Turso for the session shop only. A customer
 * that belongs to another shop (or does not exist) returns 404, never 403.
 */
import { NextResponse, type NextRequest } from "next/server";
import { balanceFor, ledgerFor } from "@/lib/calculations";
import { query } from "@/lib/db";
import { errorResponse, notFound } from "@/lib/http";
import { getSessionShop } from "@/lib/session";
import {
  COLUMNS,
  scheduleFailedRetries,
  toMemoryEvent,
  type MemoryEventRow,
} from "@/lib/memory-sync";
import type { CustomerProfile, Order, Payment, PromiseItem } from "@/lib/types";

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
  status: string;
  delivered_at: string | null;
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

interface PromiseRow {
  id: string;
  text: string;
  due_date: string;
  status: string;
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

    const [balance, ledger, orderRows, itemRows, paymentRows, promiseRows, memoryEventRows] = await Promise.all([
      balanceFor(shopId, id),
      ledgerFor(shopId, id),
      query<OrderRow>(
        "SELECT id, order_date, total_paise, delivery_date, status, delivered_at FROM orders WHERE shop_id = ? AND customer_id = ? ORDER BY order_date DESC, id DESC",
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
      query<PromiseRow>(
        "SELECT id, text, due_date, status FROM promises WHERE shop_id = ? AND customer_id = ? ORDER BY due_date, id",
        [shopId, id],
      ),
      query<MemoryEventRow>(
        `SELECT ${COLUMNS} FROM memory_events WHERE shop_id = ? AND customer_id = ? ORDER BY created_at DESC`,
        [shopId, id],
      ),
    ]);

    // Bounded retry for failed saves (max 3 attempts), triggered on load.
    const triggered = await scheduleFailedRetries(shopId, id).catch(() => 0);
    const finalMemoryEventRows =
      triggered > 0
        ? await query<MemoryEventRow>(
            `SELECT ${COLUMNS} FROM memory_events WHERE shop_id = ? AND customer_id = ? ORDER BY created_at DESC`,
            [shopId, id],
          )
        : memoryEventRows;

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
        status: o.status as Order["status"],
        deliveredAt: o.delivered_at,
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
      promises: promiseRows.map(
        (p): PromiseItem => ({
          id: p.id,
          customerId: id,
          customerName: customer.name,
          text: p.text,
          dueDate: p.due_date,
          status: p.status as PromiseItem["status"],
        }),
      ),
      memoryEvents: finalMemoryEventRows.map(toMemoryEvent),
    };
    return NextResponse.json(body);
  } catch (err) {
    console.error(
      `[customer profile] failed shop=${shopId} customer=${id}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return errorResponse("server_error", "Could not load this customer", 500);
  }
}
