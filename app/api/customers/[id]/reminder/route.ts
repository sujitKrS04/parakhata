/** STUB: replace in Phase 5 (reminder text from the Turso ledger). */
import { NextResponse, type NextRequest } from "next/server";
import { notFound } from "@/lib/http";
import { getSessionShop } from "@/lib/session";
import { getStubReminderText } from "@/lib/stub-data";
import type { ReminderResponse } from "@/lib/types";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;
  void shopId; // single demo shop; Phase 5 verifies the customer against it.

  const { id } = await context.params;
  const text = getStubReminderText(id);
  if (text === null) return notFound("Customer not found");

  const body: ReminderResponse = { text };
  return NextResponse.json(body);
}
