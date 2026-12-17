/** STUB: replace in Phase 2 (products from Turso). */
import { NextResponse, type NextRequest } from "next/server";
import { getSessionShop } from "@/lib/session";
import { STUB_CATALOGUE } from "@/lib/stub-data";
import type { CatalogueResponse } from "@/lib/types";

export async function GET(request: NextRequest) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;
  void shopId; // single demo shop; Phase 2 scopes the query by session shop id.

  const body: CatalogueResponse = STUB_CATALOGUE;
  return NextResponse.json(body);
}
