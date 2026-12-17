/**
 * Real draft pipeline (Phase 3).
 *
 * Order of operations:
 * 1. Refresh this customer's pending/syncing memory_events against Geniffy
 *    (non-blocking). Still unfinished -> "syncing". Any failed -> "error".
 * 2. recall() (briefing), then contextFor() for the most recent confirmed
 *    order with every item/quantity/unit plus current due. Either failing
 *    -> "error" with requestId. Nothing found -> "empty".
 * 3. The model (lib/ai.ts) extracts recalled items vs new changes from the
 *    recalled text only. Code verifies recalled items against that text,
 *    applies catalogue prices and computes totals. Conflicts, unverifiable
 *    recalled items, or a recalled due that disagrees with the Turso ledger
 *    become a clarification. Gaps are never filled from Turso order history.
 */
import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { draftOrder, AiDraftError } from "@/lib/ai";
import { balanceFor } from "@/lib/calculations";
import { getDb, query } from "@/lib/db";
import { errorResponse, notFound } from "@/lib/http";
import { contextFor, recall } from "@/lib/memory";
import { refreshCustomerMemoryEvents } from "@/lib/memory-sync";
import { checkRateLimit } from "@/lib/rate-limit";
import { getSessionShop } from "@/lib/session";
import type { DraftItem, DraftResponse, Product } from "@/lib/types";

export const maxDuration = 60;

const schema = z.object({
  customerId: z.string().min(1),
  message: z.string().min(1),
});

function requestIdOf(err: unknown): string | undefined {
  const rid = (err as { requestId?: unknown } | null)?.requestId;
  return typeof rid === "string" && rid.length > 0 ? rid : undefined;
}

/** All due amounts mentioned in recalled text, in order of appearance. */
function dueAmountsInText(text: string): number[] {
  const patterns = [
    /due\s+Rs\s*([\d,]+(?:\.\d+)?)/gi,
    /Rs\s*([\d,]+(?:\.\d+)?)\s+(?:is\s+)?(?:still\s+)?due\b/gi,
    /(?:owes|owed|owing)\s+Rs\s*([\d,]+(?:\.\d+)?)/gi,
  ];
  const found: Array<{ index: number; paise: number }> = [];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const rupees = Number(match[1].replaceAll(",", ""));
      if (Number.isFinite(rupees)) {
        found.push({ index: match.index ?? 0, paise: Math.round(rupees * 100) });
      }
    }
  }
  found.sort((a, b) => a.index - b.index);
  return [...new Set(found.map((f) => f.paise))];
}

function unitWord(packSize: string): string {
  const match = packSize.trim().match(/([a-z]+)$/i);
  return match ? match[1].toLowerCase() : "";
}

export async function POST(request: NextRequest) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "bad_request", message: "customerId and message are required" } },
      { status: 400 },
    );
  }
  const { customerId, message } = parsed.data;
  const draftId = `draft_${randomUUID()}`;

  try {
    const customers = await query<{ id: string; name: string }>(
      "SELECT id, name FROM customers WHERE shop_id = ? AND id = ? LIMIT 1",
      [shopId, customerId],
    );
    const customer = customers[0];
    if (!customer) return notFound("Customer not found");

    const rate = checkRateLimit(`drafts:${shopId}:${customerId}`);
    if (!rate.allowed) {
      return errorResponse("rate_limited", "Too many requests. Wait a moment and try again.", 429);
    }

    const balance = await balanceFor(shopId, customerId);
    const ledger = { duePaise: balance.duePaise };

    // 1. Refresh unfinished memory saves without blocking on learning.
    const refresh = await refreshCustomerMemoryEvents(shopId, customerId);
    if (refresh.pending > 0) {
      const body: DraftResponse = { draftId, recall: { status: "syncing" }, ledger };
      return NextResponse.json(body);
    }
    if (refresh.failedEvent) {
      const body: DraftResponse = {
        draftId,
        recall: {
          status: "error",
          ...(refresh.failedEvent.request_id
            ? { requestId: refresh.failedEvent.request_id }
            : {}),
        },
        ledger,
      };
      return NextResponse.json(body);
    }

    // 2. Recall first (briefing), then context for the last confirmed order.
    let recalled: Awaited<ReturnType<typeof recall>>;
    try {
      recalled = await recall(shopId, customerId, message);
    } catch (err) {
      const body: DraftResponse = {
        draftId,
        recall: { status: "error", ...(requestIdOf(err) ? { requestId: requestIdOf(err) } : {}) },
        ledger,
      };
      return NextResponse.json(body);
    }
    if (recalled.status === "error") {
      const body: DraftResponse = {
        draftId,
        recall: {
          status: "error",
          ...(recalled.requestId ? { requestId: recalled.requestId } : {}),
        },
        ledger,
      };
      return NextResponse.json(body);
    }
    if (recalled.status === "syncing") {
      const body: DraftResponse = { draftId, recall: { status: "syncing" }, ledger };
      return NextResponse.json(body);
    }

    const question =
      `What was ${customer.name}'s most recent confirmed order? ` +
      `List its date, every item with quantity and unit, and how much ${customer.name} still owes.`;
    let contextText = "";
    let contextMemoriesText = "";
    try {
      const ctx = await contextFor(shopId, customerId, question);
      contextText = ctx.empty ? "" : ctx.text;
      contextMemoriesText = ctx.memories.map((m) => m.text).join("\n");
    } catch (err) {
      const body: DraftResponse = {
        draftId,
        recall: { status: "error", ...(requestIdOf(err) ? { requestId: requestIdOf(err) } : {}) },
        ledger,
      };
      return NextResponse.json(body);
    }

    const briefingText = recalled.status === "found" ? (recalled.text ?? "") : "";
    const recalledText = [briefingText, contextText].filter((t) => t.trim().length > 0).join("\n\n");
    if (!recalledText) {
      const body: DraftResponse = { draftId, recall: { status: "empty" }, ledger };
      return NextResponse.json(body);
    }

    const catalogue = await query<{ id: string; name: string; pack_size: string; price_paise: number }>(
      "SELECT id, name, pack_size, price_paise FROM products WHERE shop_id = ? ORDER BY id",
      [shopId],
    );
    const products: Product[] = catalogue.map((p) => ({
      id: p.id,
      name: p.name,
      packSize: p.pack_size,
      pricePaise: Number(p.price_paise),
    }));
    const productById = new Map(products.map((p) => [p.id, p]));

    // 3. Model extraction, then code-side verification and pricing.
    let draft: DraftResponse["draft"];
    const warnings: string[] = [];
    try {
      const ai = await draftOrder({
        customerName: customer.name,
        customerId,
        message,
        recalledText,
        catalogue: products,
      });

      // Verification corpus: recalled text plus the structured memories
      // contextFor returned (also Geniffy text), since rendered briefings can cap facts.
      const normalized = `${recalledText}\n${contextMemoriesText}`.toLowerCase().replace(/\s+/g, " ");
      const unverifiable = ai.recalledItems.filter((item) => {
        const product = productById.get(item.productId);
        if (!product) return true;
        const nameToken = product.name.trim().split(/\s+/).at(-1)?.toLowerCase() ?? "";
        const unit = unitWord(product.packSize);
        return !(
          normalized.includes(nameToken) &&
          normalized.includes(String(item.quantity)) &&
          (!unit || normalized.includes(unit))
        );
      });

      const briefingDues = dueAmountsInText(briefingText);
      const contextDues = dueAmountsInText(contextText);

      if (unverifiable.length > 0) {
        console.error(
          `[drafts] unverifiable recalled items shop=${shopId} customer=${customerId} products=${unverifiable.map((i) => i.productId).join(",")}`,
        );
        draft = {
          items: [],
          totalPaise: 0,
          priceChanges: [],
          clarification:
            "I could not confirm every recalled item from memory. Please check the order and reword the message.",
        };
      } else {
        const items: DraftItem[] = ai.items.map((item) => {
          const product = productById.get(item.productId)!;
          return {
            productId: product.id,
            name: product.name,
            quantity: item.quantity,
            unit: product.packSize,
            unitPricePaise: product.pricePaise,
            lineTotalPaise: product.pricePaise * item.quantity,
          };
        });
        const totalPaise = items.reduce((sum, i) => sum + i.lineTotalPaise, 0);

        const clarifications: string[] = [];
        if (ai.clarification) clarifications.push(ai.clarification);
        // Due mismatch warns, never blocks: the ledger figure is used.
        const differingDue =
          [...contextDues, ...briefingDues].find((d) => d !== balance.duePaise) ?? null;
        if (differingDue !== null) {
          const fmt = (paise: number) =>
            (paise / 100).toLocaleString("en-IN", {
              maximumFractionDigits: paise % 100 === 0 ? 0 : 2,
            });
          warnings.push(
            `Memory says Rs ${fmt(differingDue)} due; your ledger says Rs ${fmt(balance.duePaise)}. The ledger figure is used.`,
          );
        }

        draft = {
          items,
          totalPaise,
          priceChanges: [],
          ...(clarifications.length > 0 ? { clarification: clarifications.join(" ") } : {}),
        };
      }
    } catch (err) {
      if (err instanceof AiDraftError && (err.kind === "rate_limited" || err.kind === "timeout")) {
        console.error(
          `[drafts] model unavailable shop=${shopId} customer=${customerId} kind=${err.kind} requestId=${err.requestId ?? "-"}: ${err.message}`,
        );
        const body: DraftResponse = {
          draftId,
          recall: {
            status: "error",
            ...(err.requestId ? { requestId: err.requestId } : {}),
          },
          ledger,
        };
        return NextResponse.json(body);
      }
      if (err instanceof AiDraftError) {
        console.error(`[drafts] AI draft rejected shop=${shopId} customer=${customerId}: ${err.message}`);
        draft = {
          items: [],
          totalPaise: 0,
          priceChanges: [],
          clarification: "I could not read that order clearly. Please reword it and try again.",
        };
      } else {
        throw err;
      }
    }

    await getDb().execute({
      sql: "INSERT INTO drafts (id, shop_id, customer_id, message, items_json, total_paise, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'open', ?)",
      args: [
        draftId,
        shopId,
        customerId,
        message,
        JSON.stringify(draft?.items ?? []),
        draft?.totalPaise ?? 0,
        new Date().toISOString(),
      ],
    });

    const body: DraftResponse = {
      draftId,
      recall: { status: "found", text: recalledText },
      draft,
      ...(warnings.length > 0 ? { warnings } : {}),
      ledger,
    };
    return NextResponse.json(body);
  } catch (err) {
    console.error(
      `[drafts] failed shop=${shopId} requestId=${requestIdOf(err) ?? "-"}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return errorResponse("server_error", "Could not create the draft", 500, requestIdOf(err));
  }
}
