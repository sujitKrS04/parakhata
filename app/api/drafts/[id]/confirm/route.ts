/**
 * Real confirm (Phase 3): one Turso transaction creates the order, its items
 * and two pending memory_events (order save + due snapshot), re-priced from
 * the catalogue. Idempotent per draft: a second confirm returns the same
 * order. The Geniffy save runs in after() so it survives the response.
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getDb, query } from "@/lib/db";
import { badRequest, errorResponse, notFound } from "@/lib/http";
import { processNewOrderMemory, scheduleAfter } from "@/lib/memory-sync";
import { getSessionShop } from "@/lib/session";
import type { ConfirmDraftResponse } from "@/lib/types";

export const maxDuration = 120;

const schema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().positive(),
      }),
    )
    .min(1),
});

function todayLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;

  const { id: draftId } = await context.params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return badRequest("items with productId and quantity are required");
  }

  const orderId = `ord_${draftId}`;
  const orderEventId = `mem_${orderId}_order`;

  try {
    const products = await query<{ id: string; name: string; pack_size: string; price_paise: number }>(
      "SELECT id, name, pack_size, price_paise FROM products WHERE shop_id = ? ORDER BY id",
      [shopId],
    );
    const productById = new Map(products.map((p) => [p.id, p]));

    // Merge duplicate product lines, then re-price every line from the catalogue.
    const quantityByProduct = new Map<string, number>();
    for (const item of parsed.data.items) {
      if (!productById.has(item.productId)) {
        return badRequest(`Unknown product "${item.productId}"`);
      }
      quantityByProduct.set(
        item.productId,
        (quantityByProduct.get(item.productId) ?? 0) + item.quantity,
      );
    }
    const detailedItems = [...quantityByProduct.entries()].map(([productId, quantity]) => {
      const product = productById.get(productId)!;
      return {
        productId,
        name: product.name,
        quantity,
        unit: product.pack_size,
        unitPricePaise: Number(product.price_paise),
        lineTotalPaise: Number(product.price_paise) * quantity,
      };
    });
    const totalPaise = detailedItems.reduce((sum, i) => sum + i.lineTotalPaise, 0);

    const drafts = await query<{ customer_id: string; status: string }>(
      "SELECT customer_id, status FROM drafts WHERE shop_id = ? AND id = ? LIMIT 1",
      [shopId, draftId],
    );
    const draft = drafts[0];
    if (!draft) return notFound("Draft not found");
    const customerId = draft.customer_id;

    if (draft.status === "confirmed") {
      const events = await query<{ id: string; status: string }>(
        "SELECT id, status FROM memory_events WHERE shop_id = ? AND order_id = ? ORDER BY created_at LIMIT 1",
        [shopId, orderId],
      );
      const body: ConfirmDraftResponse = {
        orderId,
        memoryEventId: events[0]?.id ?? orderEventId,
        memoryStatus: (events[0]?.status as ConfirmDraftResponse["memoryStatus"]) ?? "pending",
      };
      return NextResponse.json(body);
    }

    const now = new Date().toISOString();
    const snapshotEventId = `mem_${orderId}_snapshot`;
    const db = getDb();
    const tx = await db.transaction("write");
    try {
      await tx.execute({
        sql: "INSERT INTO orders (id, shop_id, customer_id, order_date, total_paise, delivery_date, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)",
        args: [orderId, shopId, customerId, todayLocal(), totalPaise, now],
      });
      for (const item of detailedItems) {
        await tx.execute({
          sql: "INSERT INTO order_items (id, shop_id, order_id, product_id, name, quantity, unit, unit_price_paise, line_total_paise) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
          args: [
            `${orderId}_${item.productId}`,
            shopId,
            orderId,
            item.productId,
            item.name,
            item.quantity,
            item.unit,
            item.unitPricePaise,
            item.lineTotalPaise,
          ],
        });
      }
      await tx.execute({
        sql: "UPDATE drafts SET status = 'confirmed', items_json = ?, total_paise = ? WHERE shop_id = ? AND id = ?",
        args: [JSON.stringify(detailedItems), totalPaise, shopId, draftId],
      });
      for (const eventId of [orderEventId, snapshotEventId]) {
        await tx.execute({
          sql: "INSERT INTO memory_events (id, shop_id, customer_id, order_id, status, attempts, created_at, updated_at) VALUES (?, ?, ?, ?, 'pending', 0, ?, ?)",
          args: [eventId, shopId, customerId, orderId, now, now],
        });
      }
      await tx.commit();
    } catch (err) {
      await tx.rollback();
      throw err;
    }

    scheduleAfter(async () => {
      try {
        await processNewOrderMemory(shopId, customerId, orderId);
      } catch (err) {
        console.error(
          `[confirm] memory save failed shop=${shopId} customer=${customerId} order=${orderId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    });

    const body: ConfirmDraftResponse = {
      orderId,
      memoryEventId: orderEventId,
      memoryStatus: "pending",
    };
    return NextResponse.json(body);
  } catch (err) {
    console.error(
      `[confirm] failed shop=${shopId} draft=${draftId}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return errorResponse("server_error", "Could not confirm this order", 500);
  }
}
