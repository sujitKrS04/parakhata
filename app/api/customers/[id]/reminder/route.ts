/**
 * Real reminder (Phase 5): Groq drafts the wording, code inserts/verifies
 * every amount against the ledger and promises table. A draft whose numbers
 * do not match the ledger is rejected for a fixed template. A Groq 429 or
 * timeout returns the shared error shape with the request id instead of a
 * guessed message.
 */
import { NextResponse, type NextRequest } from "next/server";
import { AiDraftError, draftReminderMessage } from "@/lib/ai";
import { balanceFor } from "@/lib/calculations";
import { query } from "@/lib/db";
import { errorResponse, notFound } from "@/lib/http";
import { checkRateLimit } from "@/lib/rate-limit";
import { getSessionShop } from "@/lib/session";
import type { ReminderResponse } from "@/lib/types";

export const maxDuration = 60;

function todayLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function rupeesText(paise: number): string {
  return (paise / 100).toLocaleString("en-IN", {
    maximumFractionDigits: paise % 100 === 0 ? 0 : 2,
  });
}

function fallbackText(customerName: string, duePaise: number): string {
  if (duePaise > 0) {
    return `Hello ${customerName}, Rs ${rupeesText(duePaise)} is due. Please pay when you can. Abar dekha hobe, dhonnobad!`;
  }
  return `Hello ${customerName}, nothing is due right now. Thank you for shopping with us. Abar dekha hobe, dhonnobad!`;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;

  const { id } = await context.params;
  try {
    const customers = await query<{ id: string; name: string }>(
      "SELECT id, name FROM customers WHERE shop_id = ? AND id = ? LIMIT 1",
      [shopId, id],
    );
    const customer = customers[0];
    if (!customer) return notFound("Customer not found");

    const rate = checkRateLimit(`reminder:${shopId}:${id}`);
    if (!rate.allowed) {
      return errorResponse("rate_limited", "Too many requests. Wait a moment and try again.", 429);
    }

    const balance = await balanceFor(shopId, id);
    const duePaise = balance.duePaise;
    const promises = await query<{ text: string; due_date: string }>(
      "SELECT text, due_date FROM promises WHERE shop_id = ? AND customer_id = ? AND status = 'open' AND due_date <= ? ORDER BY due_date, id",
      [shopId, id, todayLocal()],
    );

    let text: string;
    try {
      const drafted = await draftReminderMessage({
        customerName: customer.name,
        dueRupeesText: rupeesText(duePaise),
        promises: promises.map((p) => ({ text: p.text, dueDate: p.due_date })),
      });
      const amounts = [...drafted.matchAll(/Rs\s*([\d,]+(?:\.\d+)?)/g)].map((m) =>
        Math.round(Number(m[1].replaceAll(",", "")) * 100),
      );
      const numbersOk =
        duePaise > 0
          ? amounts.length > 0 && amounts.every((a) => a === duePaise)
          : amounts.length === 0;
      text = numbersOk ? drafted : fallbackText(customer.name, duePaise);
      if (!numbersOk) {
        console.error(
          `[reminder] model draft rejected (amount mismatch) shop=${shopId} customer=${id}`,
        );
      }
    } catch (err) {
      if (err instanceof AiDraftError && err.kind === "rate_limited") {
        return errorResponse(
          "model_rate_limited",
          "Reminder service is busy. Try again in a little while.",
          429,
          err.requestId,
        );
      }
      if (err instanceof AiDraftError && err.kind === "timeout") {
        return errorResponse(
          "model_timeout",
          "Reminder service timed out. Try again.",
          504,
          err.requestId,
        );
      }
      console.error(
        `[reminder] model unavailable, using template shop=${shopId} customer=${id}: ${err instanceof Error ? err.message : String(err)}`,
      );
      text = fallbackText(customer.name, duePaise);
    }

    const body: ReminderResponse = { text, amountPaise: duePaise };
    return NextResponse.json(body);
  } catch (err) {
    console.error(
      `[reminder] failed shop=${shopId} customer=${id}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return errorResponse("server_error", "Could not prepare this reminder", 500);
  }
}
