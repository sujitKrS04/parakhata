/**
 * Real forget (Phase 5): forgets the customer's Geniffy space and deletes
 * their memory_events rows. Orders and payments (the ledger) stay.
 */
import { NextResponse, type NextRequest } from "next/server";
import { getDb, query } from "@/lib/db";
import { errorResponse, notFound } from "@/lib/http";
import { forgetCustomer } from "@/lib/memory";
import { getSessionShop } from "@/lib/session";
import type { ForgetCustomerResponse } from "@/lib/types";

export const maxDuration = 60;

export async function POST(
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

    await forgetCustomer(shopId, id);
    await getDb().execute({
      sql: "DELETE FROM memory_events WHERE shop_id = ? AND customer_id = ?",
      args: [shopId, id],
    });

    const body: ForgetCustomerResponse = { customerId: id, forgotten: true };
    return NextResponse.json(body);
  } catch (err) {
    console.error(
      `[forget] failed shop=${shopId} customer=${id}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return errorResponse("server_error", "Could not forget this customer", 500);
  }
}
