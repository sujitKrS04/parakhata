/**
 * Real retry (Phase 3): re-queues a failed/pending memory save without
 * duplicating a save that already learned. Ready events are returned
 * unchanged. The save itself runs in after().
 */
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { errorResponse, notFound } from "@/lib/http";
import {
  getMemoryEventRow,
  processMemoryEvent,
  scheduleAfter,
  toMemoryEvent,
} from "@/lib/memory-sync";
import { getSessionShop } from "@/lib/session";

export const maxDuration = 120;

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;

  const { id } = await context.params;
  try {
    const row = await getMemoryEventRow(shopId, id);
    if (!row) return notFound("Memory event not found");
    if (row.status === "ready") {
      return NextResponse.json(toMemoryEvent(row));
    }

    await getDb().execute({
      sql: "UPDATE memory_events SET status = 'pending', attempts = attempts + 1, last_error = NULL, request_id = NULL, updated_at = ? WHERE shop_id = ? AND id = ?",
      args: [new Date().toISOString(), shopId, id],
    });

    scheduleAfter(async () => {
      try {
        await processMemoryEvent(shopId, id, { waitMs: 120_000 });
      } catch (err) {
        console.error(
          `[memory-events retry] failed shop=${shopId} event=${id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    });

    const refreshed = await getMemoryEventRow(shopId, id);
    return NextResponse.json(toMemoryEvent(refreshed ?? row));
  } catch (err) {
    console.error(
      `[memory-events retry] failed shop=${shopId} event=${id}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return errorResponse("server_error", "Could not retry this memory save", 500);
  }
}
