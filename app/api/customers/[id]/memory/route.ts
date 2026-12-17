/**
 * Real customer memory view (Phase 5): contextFor() for that customer's own
 * space only. Never reads Turso order history as a substitute for recall.
 */
import { NextResponse, type NextRequest } from "next/server";
import { query } from "@/lib/db";
import { errorResponse, notFound } from "@/lib/http";
import { contextFor } from "@/lib/memory";
import { getSessionShop } from "@/lib/session";
import type { CustomerMemoryResponse } from "@/lib/types";

export const maxDuration = 60;

function requestIdOf(err: unknown): string | undefined {
  const rid = (err as { requestId?: unknown } | null)?.requestId;
  return typeof rid === "string" && rid.length > 0 ? rid : undefined;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;

  const { id } = await context.params;
  try {
    const customers = await query<{ id: string }>(
      "SELECT id FROM customers WHERE shop_id = ? AND id = ? LIMIT 1",
      [shopId, id],
    );
    if (!customers[0]) return notFound("Customer not found");

    const ctx = await contextFor(
      shopId,
      id,
      "What do you remember about this customer? List orders, payments, promises and current due with dates.",
    );
    const body: CustomerMemoryResponse = {
      customerId: id,
      text: ctx.text,
      empty: ctx.empty,
      memories: ctx.memories,
    };
    return NextResponse.json(body);
  } catch (err) {
    console.error(
      `[customer memory] failed shop=${shopId} customer=${id} requestId=${requestIdOf(err) ?? "-"}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return errorResponse("server_error", "Could not load memory for this customer", 500, requestIdOf(err));
  }
}
