/** STUB: replace in Phase 3 (context() from lib/memory.ts for this customer). */
import { NextResponse, type NextRequest } from "next/server";
import { notFound } from "@/lib/http";
import { getSessionShop } from "@/lib/session";
import { getStubProfile } from "@/lib/stub-data";
import type { CustomerMemoryResponse } from "@/lib/types";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;
  void shopId; // single demo shop; Phase 3 passes the session shop id to contextFor.

  const { id } = await context.params;
  const profile = getStubProfile(id);
  if (!profile) return notFound("Customer not found");

  const name = profile.customer.name;
  const lastOrder = profile.orders[0];
  const dueRupees = Math.round(profile.balance.duePaise / 100);
  const text = lastOrder
    ? `${name} ordered ${lastOrder.items.map((i) => `${i.quantity} x ${i.name}`).join(", ")} on ${lastOrder.date}. Rs ${dueRupees} still due.`
    : "There is nothing stored about this customer yet.";

  const body: CustomerMemoryResponse = {
    customerId: id,
    text,
    empty: !lastOrder,
    memories: profile.memoryEvents
      .filter((e) => typeof e.memoryId === "number")
      .map((e) => ({
        memoryId: e.memoryId as number,
        text,
        status: e.status,
        sourceId: e.sourceId ?? null,
      })),
  };
  return NextResponse.json(body);
}
