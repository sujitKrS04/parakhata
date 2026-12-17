/**
 * STUB: replace in Phase 2 (customers from Turso).
 * ?scenario=empty returns an empty list for empty-state testing.
 */
import { NextResponse, type NextRequest } from "next/server";
import { badRequest } from "@/lib/http";
import { getSessionShop } from "@/lib/session";
import { listStubCustomerSummaries } from "@/lib/stub-data";
import type { CustomersResponse } from "@/lib/types";

export async function GET(request: NextRequest) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;
  void shopId; // single demo shop; Phase 2 scopes the query by session shop id.

  const scenario = request.nextUrl.searchParams.get("scenario");
  if (scenario !== null && scenario !== "empty") {
    return badRequest(`Unknown scenario "${scenario}"`);
  }

  const body: CustomersResponse = {
    customers: scenario === "empty" ? [] : listStubCustomerSummaries(),
  };
  return NextResponse.json(body);
}
