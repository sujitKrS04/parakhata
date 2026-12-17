/**
 * STUB: replace in Phase 3 (memory_events from Turso).
 * Cycles pending -> syncing -> ready based on elapsed time since the first
 * call for an id (about 6 seconds total), so UI polling can be tested.
 * ?scenario=failed always returns status "failed".
 */
import { NextResponse, type NextRequest } from "next/server";
import { getSessionShop } from "@/lib/session";
import type { MemoryEvent, MemoryEventStatus } from "@/lib/types";

const firstSeenAt = new Map<string, number>();

function statusFor(id: string, failed: boolean): MemoryEventStatus {
  if (failed) return "failed";
  const first = firstSeenAt.get(id);
  if (first === undefined) {
    firstSeenAt.set(id, Date.now());
    return "pending";
  }
  const elapsed = Date.now() - first;
  if (elapsed < 2000) return "pending";
  if (elapsed < 6000) return "syncing";
  return "ready";
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;
  void shopId; // single demo shop; Phase 3 scopes the query by session shop id.

  const { id } = await context.params;
  const failed = request.nextUrl.searchParams.get("scenario") === "failed";
  const status = statusFor(id, failed);
  const now = new Date().toISOString();

  const body: MemoryEvent = {
    id,
    customerId: "C001",
    orderId: "ord_1",
    status,
    sourceId: `src_${id}`,
    memoryId: status === "ready" ? 21001 : null,
    attempts: 1,
    lastError: failed ? "Stub learning failure" : null,
    requestId: failed ? "stub-memfail-1" : null,
    createdAt: "2026-12-17T10:00:00+05:30",
    updatedAt: now,
  };
  return NextResponse.json(body);
}
