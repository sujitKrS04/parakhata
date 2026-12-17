/**
 * Real daily list (Phase 5), all from Turso for the session shop:
 * deliveries to prepare today (confirmed, delivery date today or earlier),
 * collections (customers with due > 0, plus payment promises due today or
 * overdue), and promises due today or earlier also open.
 */
import { NextResponse, type NextRequest } from "next/server";
import { balanceFor } from "@/lib/calculations";
import { query } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { getSessionShop } from "@/lib/session";
import type { DailyResponse, DeliveryItem, PromiseItem } from "@/lib/types";

export const maxDuration = 30;

function todayLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

interface DeliveryRow {
  order_id: string;
  customer_id: string;
  customer_name: string;
  delivery_date: string;
}

interface PromiseRow {
  id: string;
  customer_id: string;
  customer_name: string;
  text: string;
  due_date: string;
  status: string;
  kind: string | null;
  amount_paise: number | null;
  order_id: string | null;
}

export async function GET(request: NextRequest) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;

  try {
    const today = todayLocal();

    const deliveryRows = await query<DeliveryRow>(
      `SELECT o.id AS order_id, o.customer_id, c.name AS customer_name, o.delivery_date
       FROM orders o JOIN customers c ON c.shop_id = o.shop_id AND c.id = o.customer_id
       WHERE o.shop_id = ? AND o.status = 'confirmed' AND o.delivery_date IS NOT NULL AND o.delivery_date <= ?
       ORDER BY o.delivery_date, o.id`,
      [shopId, today],
    );
    const deliveries: DeliveryItem[] = [];
    for (const row of deliveryRows) {
      const items = await query<{ name: string; quantity: number }>(
        "SELECT name, quantity FROM order_items WHERE shop_id = ? AND order_id = ? ORDER BY id",
        [shopId, row.order_id],
      );
      deliveries.push({
        orderId: row.order_id,
        customerId: row.customer_id,
        customerName: row.customer_name,
        description: items.map((i) => `${i.quantity} x ${i.name}`).join(", "),
        deliveryDate: row.delivery_date,
      });
    }

    const promiseRows = await query<PromiseRow>(
      `SELECT p.id, p.customer_id, c.name AS customer_name, p.text, p.due_date, p.status, p.kind, p.amount_paise, p.order_id
       FROM promises p JOIN customers c ON c.shop_id = p.shop_id AND c.id = p.customer_id
       WHERE p.shop_id = ? AND p.status = 'open' AND p.due_date <= ?
       ORDER BY p.due_date, p.id`,
      [shopId, today],
    );
    const promisesDue: PromiseItem[] = promiseRows.map((p) => ({
      id: p.id,
      customerId: p.customer_id,
      customerName: p.customer_name,
      text: p.text,
      dueDate: p.due_date,
      status: p.status as PromiseItem["status"],
      kind: (p.kind as PromiseItem["kind"]) ?? undefined,
      amountPaise: p.amount_paise === null ? null : Number(p.amount_paise),
      orderId: p.order_id,
    }));

    // Collections: ledger dues plus customers with payment promises due.
    const owing = await query<{ id: string; name: string }>(
      "SELECT id, name FROM customers WHERE shop_id = ? ORDER BY id",
      [shopId],
    );
    const collectionByCustomer = new Map<string, DailyResponse["collections"][number]>();
    for (const customer of owing) {
      const balance = await balanceFor(shopId, customer.id);
      if (balance.duePaise <= 0) continue;
      const latest = await query<{ id: string }>(
        "SELECT id FROM orders WHERE shop_id = ? AND customer_id = ? ORDER BY order_date DESC, id DESC LIMIT 1",
        [shopId, customer.id],
      );
      collectionByCustomer.set(customer.id, {
        customerId: customer.id,
        customerName: customer.name,
        duePaise: balance.duePaise,
        orderId: latest[0]?.id ?? null,
      });
    }
    for (const promise of promisesDue) {
      if (promise.kind !== "payment" || collectionByCustomer.has(promise.customerId)) continue;
      const balance = await balanceFor(shopId, promise.customerId);
      collectionByCustomer.set(promise.customerId, {
        customerId: promise.customerId,
        customerName: promise.customerName ?? promise.customerId,
        duePaise: balance.duePaise,
        orderId: promise.orderId ?? null,
      });
    }
    const collections = [...collectionByCustomer.values()].sort(
      (a, b) => b.duePaise - a.duePaise || a.customerName.localeCompare(b.customerName),
    );

    const body: DailyResponse = { deliveries, collections, promisesDue };
    return NextResponse.json(body);
  } catch (err) {
    console.error(
      `[daily] failed shop=${shopId}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return errorResponse("server_error", "Could not load today's list", 500);
  }
}
