/** STUB: replace in Phase 3 (retry the Geniffy save from Turso memory_events). */
import { NextResponse, type NextRequest } from "next/server";
import { getSessionShop } from "@/lib/session";
import type { MemoryEvent } from "@/lib/types";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;
  void shopId; // single demo shop; Phase 3 scopes the update by session shop id.

  const { id } = await context.params;
  const body: MemoryEvent = {
    id,
    customerId: "C001",
    orderId: "ord_1",
    status: "pending",
    sourceId: `src_${id}`,
    memoryId: null,
    attempts: 2,
    lastError: null,
    requestId: null,
    createdAt: "2026-12-17T10:00:00+05:30",
    updatedAt: new Date().toISOString(),
  };
  return NextResponse.json(body);
}
