/** STUB: replace in Phase 5 (deliveries, collections and due promises from Turso). */
import { NextResponse, type NextRequest } from "next/server";
import { getSessionShop } from "@/lib/session";
import { getStubDaily } from "@/lib/stub-data";
import type { DailyResponse } from "@/lib/types";

export async function GET(request: NextRequest) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;
  void shopId; // single demo shop; Phase 5 scopes the queries by session shop id.

  const body: DailyResponse = getStubDaily();
  return NextResponse.json(body);
}
