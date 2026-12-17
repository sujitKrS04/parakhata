/**
 * STUB: replace in Phase 3 (verify customer in Turso, then forgetCustomer
 * in lib/memory.ts for the session shop).
 */
import { NextResponse, type NextRequest } from "next/server";
import { notFound } from "@/lib/http";
import { getSessionShop } from "@/lib/session";
import { getStubProfile } from "@/lib/stub-data";
import type { ForgetCustomerResponse } from "@/lib/types";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;
  void shopId; // single demo shop; Phase 3 passes the session shop id to forgetCustomer.

  const { id } = await context.params;
  if (!getStubProfile(id)) return notFound("Customer not found");

  const body: ForgetCustomerResponse = { customerId: id, forgotten: true };
  return NextResponse.json(body);
}
