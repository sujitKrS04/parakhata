/**
 * Real payments (Phase 4): one Turso transaction writes the payment, an
 * audit row and two pending memory_events (payment sentence + due
 * snapshot). The Geniffy save runs in after() via lib/memory-sync and
 * correct()s the stored snapshot. Balances always come from the ledger
 * SUM in lib/calculations, never stored. Idempotent per idempotencyKey:
 * a repeated key returns the original payment and creates nothing new.
 */
import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { balanceFor } from "@/lib/calculations";
import { getDb, query } from "@/lib/db";
import { badRequest, errorResponse, notFound } from "@/lib/http";
import { processNewPaymentMemory, scheduleAfter } from "@/lib/memory-sync";
import { getSessionShop } from "@/lib/session";
import type { CreatePaymentResponse } from "@/lib/types";

export const maxDuration = 120;

const schema = z.object({
  customerId: z.string().min(1),
  amountPaise: z.number().int().positive(),
  orderId: z.string().optional(),
  idempotencyKey: z.string().min(1),
  method: z.string().optional(),
});

interface PaymentRow {
  id: string;
  customer_id: string;
  amount_paise: number;
  method: string | null;
  idempotency_key: string;
}

function todayLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

async function duplicateResponse(shopId: string, existing: PaymentRow): Promise<NextResponse> {
  let dueAfterPaise: number | null = null;
  const audits = await query<{ metadata_json: string | null }>(
    "SELECT metadata_json FROM audit_log WHERE shop_id = ? AND action = 'payment_created' AND entity_type = 'payments' AND entity_id = ? LIMIT 1",
    [shopId, existing.id],
  );
  try {
    const meta = audits[0]?.metadata_json ? JSON.parse(audits[0].metadata_json) : null;
    if (meta && typeof meta.dueAfterPaise === "number") dueAfterPaise = meta.dueAfterPaise;
  } catch {
    dueAfterPaise = null;
  }
  if (dueAfterPaise === null) {
    dueAfterPaise = (await balanceFor(shopId, existing.customer_id)).duePaise;
  }
  const body: CreatePaymentResponse = {
    paymentId: existing.id,
    customerId: existing.customer_id,
    amountPaise: Number(existing.amount_paise),
    dueAfterPaise,
    idempotencyKey: existing.idempotency_key,
    method: existing.method,
    duplicate: true,
    memoryEventId: `mem_${existing.id}_snapshot`,
  };
  return NextResponse.json(body);
}

export async function POST(request: NextRequest) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return badRequest("customerId, amountPaise and idempotencyKey are required");
  }
  const { customerId, amountPaise, orderId, idempotencyKey, method } = parsed.data;

  try {
    const customers = await query<{ id: string }>(
      "SELECT id FROM customers WHERE shop_id = ? AND id = ? LIMIT 1",
      [shopId, customerId],
    );
    if (!customers[0]) return notFound("Customer not found");

    const existing = await query<PaymentRow>(
      "SELECT id, customer_id, amount_paise, method, idempotency_key FROM payments WHERE idempotency_key = ? LIMIT 1",
      [idempotencyKey],
    );
    if (existing[0]) {
      return duplicateResponse(shopId, existing[0]);
    }

    const balance = await balanceFor(shopId, customerId);
    if (amountPaise > balance.duePaise) {
      return badRequest("Amount exceeds the amount due");
    }

    if (orderId) {
      const orders = await query<{ id: string }>(
        "SELECT id FROM orders WHERE shop_id = ? AND id = ? AND customer_id = ? LIMIT 1",
        [shopId, orderId, customerId],
      );
      if (!orders[0]) return notFound("Order not found");
    }

    const paymentId = `pay_${randomUUID()}`;
    const dueAfterPaise = balance.duePaise - amountPaise;
    const today = todayLocal();
    const now = new Date().toISOString();
    const paymentEventId = `mem_${paymentId}_payment`;
    const snapshotEventId = `mem_${paymentId}_snapshot`;

    const db = getDb();
    const tx = await db.transaction("write");
    try {
      await tx.execute({
        sql: "INSERT INTO payments (id, shop_id, customer_id, order_id, amount_paise, method, idempotency_key, paid_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        args: [paymentId, shopId, customerId, orderId ?? null, amountPaise, method ?? null, idempotencyKey, today, now],
      });
      await tx.execute({
        sql: "INSERT INTO audit_log (shop_id, action, entity_type, entity_id, metadata_json, created_at) VALUES (?, 'payment_created', 'payments', ?, ?, ?)",
        args: [
          shopId,
          paymentId,
          JSON.stringify({ customerId, amountPaise, dueAfterPaise, idempotencyKey }),
          now,
        ],
      });
      for (const eventId of [paymentEventId, snapshotEventId]) {
        await tx.execute({
          sql: "INSERT INTO memory_events (id, shop_id, customer_id, order_id, status, attempts, created_at, updated_at) VALUES (?, ?, ?, ?, 'pending', 0, ?, ?)",
          args: [eventId, shopId, customerId, orderId ?? null, now, now],
        });
      }
      await tx.commit();
    } catch (err) {
      await tx.rollback();
      if (err instanceof Error && err.message.includes("UNIQUE constraint failed")) {
        const raced = await query<PaymentRow>(
          "SELECT id, customer_id, amount_paise, method, idempotency_key FROM payments WHERE idempotency_key = ? LIMIT 1",
          [idempotencyKey],
        );
        if (raced[0]) return duplicateResponse(shopId, raced[0]);
      }
      throw err;
    }

    scheduleAfter(async () => {
      try {
        await processNewPaymentMemory(shopId, customerId, paymentId);
      } catch (err) {
        console.error(
          `[payments] memory save failed shop=${shopId} customer=${customerId} payment=${paymentId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    });

    const body: CreatePaymentResponse = {
      paymentId,
      customerId,
      amountPaise,
      dueAfterPaise,
      idempotencyKey,
      method: method ?? null,
      duplicate: false,
      memoryEventId: snapshotEventId,
    };
    return NextResponse.json(body);
  } catch (err) {
    console.error(
      `[payments] failed shop=${shopId} customer=${customerId}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return errorResponse("server_error", "Could not record this payment", 500);
  }
}
