/**
 * Real deliver (Phase 5): marks a confirmed order delivered for the session
 * shop, with an audit row. Orders from another shop (or unknown) return 404.
 * Re-delivering an already delivered order returns its delivered result.
 */
import { NextResponse, type NextRequest } from "next/server";
import { getDb, query } from "@/lib/db";
import { errorResponse, notFound } from "@/lib/http";
import { getSessionShop } from "@/lib/session";
import type { DeliverOrderResponse } from "@/lib/types";

export const maxDuration = 30;

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;

  const { id } = await context.params;
  try {
    const rows = await query<{ id: string; customer_id: string; status: string; delivered_at: string | null }>(
      "SELECT id, customer_id, status, delivered_at FROM orders WHERE shop_id = ? AND id = ? LIMIT 1",
      [shopId, id],
    );
    const order = rows[0];
    if (!order) return notFound("Order not found");

    if (order.status === "delivered") {
      const body: DeliverOrderResponse = {
        orderId: order.id,
        customerId: order.customer_id,
        status: "delivered",
        deliveredAt: order.delivered_at ?? new Date().toISOString(),
      };
      return NextResponse.json(body);
    }

    const now = new Date().toISOString();
    const db = getDb();
    const tx = await db.transaction("write");
    try {
      await tx.execute({
        sql: "UPDATE orders SET status = 'delivered', delivered_at = ? WHERE shop_id = ? AND id = ? AND status <> 'delivered'",
        args: [now, shopId, id],
      });
      await tx.execute({
        sql: "INSERT INTO audit_log (shop_id, action, entity_type, entity_id, metadata_json, created_at) VALUES (?, 'order_delivered', 'orders', ?, ?, ?)",
        args: [shopId, id, JSON.stringify({ customerId: order.customer_id }), now],
      });
      await tx.commit();
    } catch (err) {
      await tx.rollback();
      throw err;
    }

    const body: DeliverOrderResponse = {
      orderId: order.id,
      customerId: order.customer_id,
      status: "delivered",
      deliveredAt: now,
    };
    return NextResponse.json(body);
  } catch (err) {
    console.error(
      `[deliver] failed shop=${shopId} order=${id}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return errorResponse("server_error", "Could not mark this order delivered", 500);
  }
}
