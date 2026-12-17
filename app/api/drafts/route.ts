/**
 * STUB: replace in Phase 3 (real recall + Gemini draft against Turso/Geniffy).
 *
 * Scenario flags via ?scenario= on POST /api/drafts (UI state testing):
 *   found         recall status "found", with a draft from the last order
 *   empty         recall status "empty", no draft (ask the shopkeeper)
 *   syncing       recall status "syncing", no draft (memory still learning)
 *   error         recall status "error" with a requestId, no draft
 *   clarification recall "found" with a draft asking which item was meant
 *   pricechange   recall "found" with a draft whose price changed vs last time
 * No ?scenario= defaults to "found".
 *
 * Phase 3 implementation notes — NOT implemented in this stub:
 * - The real route must call briefing() first, then also call context() with a
 *   question asking for the customer's last confirmed order with every item
 *   and quantity, because briefing() can omit items (seen in G5: Rahul's
 *   mustard oil was missing from the briefing facts).
 * - The draft must be rejected or sent for clarification if any item cannot
 *   be found in the recalled text.
 * - The route must report "syncing" instead of "empty" when Turso
 *   memory_events for that customer are pending or syncing (status only,
 *   never order history).
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, notFound } from "@/lib/http";
import { getSessionShop } from "@/lib/session";
import { getStubProduct, getStubProfile } from "@/lib/stub-data";
import type { DraftItem, DraftResponse, PriceChange } from "@/lib/types";

const schema = z.object({
  customerId: z.string().min(1),
  message: z.string().min(1),
});

const SCENARIOS = ["found", "empty", "syncing", "error", "clarification", "pricechange"] as const;
type Scenario = (typeof SCENARIOS)[number];

function draftItem(productId: string, quantity: number): DraftItem {
  const product = getStubProduct(productId);
  if (!product) throw new Error(`unknown stub product ${productId}`);
  return {
    productId,
    name: product.name,
    quantity,
    unit: product.packSize,
    unitPricePaise: product.pricePaise,
    lineTotalPaise: product.pricePaise * quantity,
  };
}

function totalOf(items: DraftItem[]): number {
  return items.reduce((sum, i) => sum + i.lineTotalPaise, 0);
}

export async function POST(request: NextRequest) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return badRequest("customerId and message are required");
  }
  const { customerId } = parsed.data;

  const rawScenario = request.nextUrl.searchParams.get("scenario");
  const scenario: Scenario = rawScenario === null ? "found" : (rawScenario as Scenario);
  if (!SCENARIOS.includes(scenario)) {
    return badRequest(`Unknown scenario "${rawScenario}"`);
  }

  const profile = getStubProfile(customerId);
  if (!profile) return notFound("Customer not found");
  void shopId; // single demo shop; Phase 3 verifies customer against session shop.

  const name = profile.customer.name;
  const lastOrder = profile.orders[0];
  const recalledText = lastOrder
    ? `On ${lastOrder.date}, customer ${name} (${customerId}) ordered ${lastOrder.items
        .map((i) => `${i.quantity} x ${i.name}`)
        .join(", ")}. Total Rs ${lastOrder.totalPaise / 100}, paid Rs ${
        lastOrder.paidPaise / 100
      }, due Rs ${lastOrder.duePaise / 100}.`
    : "";

  const baseItems: DraftItem[] = [draftItem("P001", 2), draftItem("P002", 1), draftItem("P003", 1)];

  let body: DraftResponse;
  switch (scenario) {
    case "empty":
      body = {
        draftId: "draft_stub_1",
        recall: { status: "empty" },
        ledger: { duePaise: profile.balance.duePaise },
      };
      break;
    case "syncing":
      body = {
        draftId: "draft_stub_1",
        recall: { status: "syncing" },
        ledger: { duePaise: profile.balance.duePaise },
      };
      break;
    case "error":
      body = {
        draftId: "draft_stub_1",
        recall: { status: "error", requestId: "stub-draft-error-1" },
        ledger: { duePaise: profile.balance.duePaise },
      };
      break;
    case "clarification":
      body = {
        draftId: "draft_stub_1",
        recall: { status: "found", text: recalledText },
        draft: {
          items: [],
          totalPaise: 0,
          priceChanges: [],
          clarification: `Which atta pack did ${name} mean — 1 kg or 5 kg?`,
        },
        ledger: { duePaise: profile.balance.duePaise },
      };
      break;
    case "pricechange": {
      const priceChanges: PriceChange[] = [
        {
          productId: "P003",
          name: "Mustard Oil",
          previousPricePaise: 18500,
          currentPricePaise: 21000,
        },
      ];
      body = {
        draftId: "draft_stub_1",
        recall: { status: "found", text: recalledText },
        draft: { items: baseItems, totalPaise: totalOf(baseItems), priceChanges },
        ledger: { duePaise: profile.balance.duePaise },
      };
      break;
    }
    default:
      body = {
        draftId: "draft_stub_1",
        recall: { status: "found", text: recalledText },
        draft: { items: baseItems, totalPaise: totalOf(baseItems), priceChanges: [] },
        ledger: { duePaise: profile.balance.duePaise },
      };
  }

  return NextResponse.json(body);
}
