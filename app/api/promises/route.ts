/** STUB: replace in Phase 4 (promises in Turso). */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, notFound } from "@/lib/http";
import { getSessionShop } from "@/lib/session";
import { getStubProfile } from "@/lib/stub-data";
import type { CreatePromiseResponse } from "@/lib/types";

const schema = z.object({
  customerId: z.string().min(1),
  text: z.string().min(1),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dueDate must be YYYY-MM-DD"),
});

let counter = 0;

export async function POST(request: NextRequest) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;
  void shopId; // single demo shop; Phase 4 scopes the insert by session shop id.

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return badRequest("customerId, text and a YYYY-MM-DD dueDate are required");
  }
  const { customerId, text, dueDate } = parsed.data;

  const profile = getStubProfile(customerId);
  if (!profile) return notFound("Customer not found");

  counter += 1;
  const body: CreatePromiseResponse = {
    promise: {
      id: `prom_stub_${counter}`,
      customerId,
      customerName: profile.customer.name,
      text,
      dueDate,
      status: "open",
    },
  };
  return NextResponse.json(body);
}
