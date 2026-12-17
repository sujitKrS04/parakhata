/**
 * Real memory-event status (Phase 3): refreshes the row against Geniffy
 * with one non-blocking status check, then returns the stored event.
 * Never waits for learning.
 */
import { NextResponse, type NextRequest } from "next/server";
import { errorResponse, notFound } from "@/lib/http";
import { getMemoryEventRow, refreshMemoryEvent, toMemoryEvent } from "@/lib/memory-sync";
import { getSessionShop } from "@/lib/session";

export const maxDuration = 30;

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;

  const { id } = await context.params;
  try {
    const row = await getMemoryEventRow(shopId, id);
    if (!row) return notFound("Memory event not found");
    const refreshed = await refreshMemoryEvent(shopId, row);
    return NextResponse.json(toMemoryEvent(refreshed));
  } catch (err) {
    console.error(
      `[memory-events] failed shop=${shopId} event=${id}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return errorResponse("server_error", "Could not load this memory event", 500);
  }
}
