/**
 * Real promises (Phase 5): one Turso transaction writes the promise, an
 * audit row and a pending memory_event. The memory save runs in after().
 * Idempotent per idempotencyKey: a repeated key returns the original
 * promise and creates nothing new.
 */
import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getDb, query } from "@/lib/db";
import { badRequest, errorResponse, notFound } from "@/lib/http";
import { processNewPromiseMemory, scheduleAfter } from "@/lib/memory-sync";
import { getSessionShop } from "@/lib/session";
import type { CreatePromiseResponse, PromiseItem } from "@/lib/types";

export const maxDuration = 60;

const schema = z.object({
  customerId: z.string().min(1),
  kind: z.enum(["delivery", "payment"]),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dueDate must be YYYY-MM-DD"),
  amountPaise: z.number().int().positive().optional(),
  orderId: z.string().optional(),
  text: z.string().min(1).optional(),
  idempotencyKey: z.string().min(1).optional(),
});

function rs(paise: number): string {
  return paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2);
}

interface PromiseRow {
  id: string;
  customer_id: string;
  text: string;
  due_date: string;
  status: string;
  kind: string | null;
  amount_paise: number | null;
  order_id: string | null;
}

function toPromiseItem(row: PromiseRow, customerName: string): PromiseItem {
  return {
    id: row.id,
    customerId: row.customer_id,
    customerName,
    text: row.text,
    dueDate: row.due_date,
    status: row.status as PromiseItem["status"],
    kind: (row.kind as PromiseItem["kind"]) ?? undefined,
    amountPaise: row.amount_paise === null ? null : Number(row.amount_paise),
    orderId: row.order_id,
  };
}

const PROMISE_COLUMNS =
  "id, customer_id, text, due_date, status, kind, amount_paise, order_id";

export async function POST(request: NextRequest) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return badRequest("customerId, kind, dueDate and amountPaise for payment promises are required");
  }
  const { customerId, kind, dueDate, amountPaise, orderId, text, idempotencyKey } = parsed.data;

  try {
    const customers = await query<{ id: string; name: string }>(
      "SELECT id, name FROM customers WHERE shop_id = ? AND id = ? LIMIT 1",
      [shopId, customerId],
    );
    const customer = customers[0];
    if (!customer) return notFound("Customer not found");

    if (idempotencyKey) {
      const existing = await query<PromiseRow>(
        `SELECT ${PROMISE_COLUMNS} FROM promises WHERE idempotency_key = ? LIMIT 1`,
        [idempotencyKey],
      );
      if (existing[0]) {
        const body: CreatePromiseResponse = {
          promise: toPromiseItem(existing[0], customer.name),
          memoryEventId: `mem_${existing[0].id}_promise`,
        };
        return NextResponse.json(body);
      }
    }

    if (kind === "payment" && amountPaise === undefined) {
      return badRequest("amountPaise is required for a payment promise");
    }
    if (orderId) {
      const orders = await query<{ id: string }>(
        "SELECT id FROM orders WHERE shop_id = ? AND id = ? AND customer_id = ? LIMIT 1",
        [shopId, orderId, customerId],
      );
      if (!orders[0]) return notFound("Order not found");
    }

    const promiseText =
      text ??
      (kind === "payment"
        ? `Pay Rs ${rs(amountPaise ?? 0)}`
        : orderId
          ? `Receive delivery for order ${orderId}`
          : "Receive delivery");

    const promiseId = `prom_${randomUUID()}`;
    const now = new Date().toISOString();
    const db = getDb();
    const tx = await db.transaction("write");
    try {
      await tx.execute({
        sql: "INSERT INTO promises (id, shop_id, customer_id, text, due_date, status, kind, amount_paise, order_id, idempotency_key, created_at) VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?)",
        args: [promiseId, shopId, customerId, promiseText, dueDate, kind, amountPaise ?? null, orderId ?? null, idempotencyKey ?? null, now],
      });
      await tx.execute({
        sql: "INSERT INTO audit_log (shop_id, action, entity_type, entity_id, metadata_json, created_at) VALUES (?, 'promise_created', 'promises', ?, ?, ?)",
        args: [
          shopId,
          promiseId,
          JSON.stringify({ customerId, kind, amountPaise: amountPaise ?? null, dueDate, orderId: orderId ?? null, idempotencyKey: idempotencyKey ?? null }),
          now,
        ],
      });
      await tx.execute({
        sql: "INSERT INTO memory_events (id, shop_id, customer_id, order_id, status, attempts, created_at, updated_at) VALUES (?, ?, ?, ?, 'pending', 0, ?, ?)",
        args: [`mem_${promiseId}_promise`, shopId, customerId, orderId ?? null, now, now],
      });
      await tx.commit();
    } catch (err) {
      await tx.rollback();
      if (idempotencyKey && err instanceof Error && err.message.includes("UNIQUE constraint failed")) {
        const raced = await query<PromiseRow>(
          `SELECT ${PROMISE_COLUMNS} FROM promises WHERE idempotency_key = ? LIMIT 1`,
          [idempotencyKey],
        );
        if (raced[0]) {
          const body: CreatePromiseResponse = {
            promise: toPromiseItem(raced[0], customer.name),
            memoryEventId: `mem_${raced[0].id}_promise`,
          };
          return NextResponse.json(body);
        }
      }
      throw err;
    }

    scheduleAfter(async () => {
      try {
        await processNewPromiseMemory(shopId, customerId, promiseId);
      } catch (err) {
        console.error(
          `[promises] memory save failed shop=${shopId} customer=${customerId} promise=${promiseId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    });

    const promise: PromiseItem = {
      id: promiseId,
      customerId,
      customerName: customer.name,
      text: promiseText,
      dueDate,
      status: "open",
      kind,
      amountPaise: amountPaise ?? null,
      orderId: orderId ?? null,
    };
    const body: CreatePromiseResponse = { promise, memoryEventId: `mem_${promiseId}_promise` };
    return NextResponse.json(body);
  } catch (err) {
    console.error(
      `[promises] failed shop=${shopId}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return errorResponse("server_error", "Could not save this promise", 500);
  }
}
