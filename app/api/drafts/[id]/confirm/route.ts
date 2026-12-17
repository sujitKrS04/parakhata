/** STUB: replace in Phase 3 (real order + memory_event transaction). */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { badRequest } from "@/lib/http";
import { getSessionShop } from "@/lib/session";
import { getStubProduct } from "@/lib/stub-data";
import type { ConfirmDraftResponse } from "@/lib/types";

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

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;
  void shopId; // single demo shop; Phase 3 scopes the transaction by session shop id.
  void (await context.params).id; // stub draft ids are not persisted yet.

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return badRequest("items with productId and quantity are required");
  }
  for (const item of parsed.data.items) {
    if (!getStubProduct(item.productId)) {
      return badRequest(`Unknown product "${item.productId}"`);
    }
  }

  const body: ConfirmDraftResponse = {
    orderId: "ord_stub_new",
    memoryEventId: "mem_stub_new",
    memoryStatus: "pending",
  };
  return NextResponse.json(body);
}
