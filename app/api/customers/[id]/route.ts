/** STUB: replace in Phase 2 (profile, ledger and orders from Turso). */
import { NextResponse, type NextRequest } from "next/server";
import { notFound } from "@/lib/http";
import { getSessionShop } from "@/lib/session";
import { getStubProfile } from "@/lib/stub-data";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;
  void shopId; // single demo shop; Phase 2 verifies the customer belongs to it.

  const { id } = await context.params;
  const profile = getStubProfile(id);
  if (!profile) return notFound("Customer not found");
  return NextResponse.json(profile);
}
