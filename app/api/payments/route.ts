/**
 * STUB: replace in Phase 4 (payments in Turso, idempotency_key UNIQUE).
 * The in-memory map below simulates idempotency within one server process.
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, notFound } from "@/lib/http";
import { getSessionShop } from "@/lib/session";
import { getStubDuePaise } from "@/lib/stub-data";
import type { CreatePaymentResponse } from "@/lib/types";

const schema = z.object({
  customerId: z.string().min(1),
  amountPaise: z.number().int().positive(),
  orderId: z.string().optional(),
  idempotencyKey: z.string().min(1),
  method: z.string().optional(),
});

const byIdempotencyKey = new Map<string, CreatePaymentResponse>();

export async function POST(request: NextRequest) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;
  void shopId; // single demo shop; Phase 4 scopes the insert by session shop id.

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return badRequest("customerId, amountPaise and idempotencyKey are required");
  }
  const { customerId, amountPaise, idempotencyKey, method } = parsed.data;

  const existing = byIdempotencyKey.get(idempotencyKey);
  if (existing) {
    return NextResponse.json({ ...existing, duplicate: true });
  }

  const duePaise = getStubDuePaise(customerId);
  if (duePaise === null) return notFound("Customer not found");

  const body: CreatePaymentResponse = {
    paymentId: `pay_stub_${byIdempotencyKey.size + 1}`,
    customerId,
    amountPaise,
    dueAfterPaise: duePaise - amountPaise,
    idempotencyKey,
    method: method ?? null,
    duplicate: false,
  };
  byIdempotencyKey.set(idempotencyKey, body);
  return NextResponse.json(body);
}
