/**
 * lib/ai.ts unit tests with a stubbed Gemini fetch. No network.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { AiDraftError, draftOrder } from "./ai";
import type { Product } from "./types";

process.env.GEMINI_API_KEY ||= "test-gemini-key";

const CATALOGUE: Product[] = [
  { id: "P001", name: "Basmati Rice", packSize: "1 kg", pricePaise: 6000 },
  { id: "P002", name: "Wheat Atta", packSize: "1 kg", pricePaise: 4000 },
  { id: "P003", name: "Mustard Oil", packSize: "1 L", pricePaise: 21000 },
];

function stubGemini(payloadText: string, ok = true): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok,
      status: ok ? 200 : 500,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: payloadText }] } }],
      }),
    })),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const baseArgs = {
  customerName: "Rahul",
  customerId: "C001",
  message: "same as last time",
  recalledText: "On 2026-12-09, customer Rahul (C001) ordered 6 kg Basmati Rice.",
  catalogue: CATALOGUE,
};

describe("draftOrder", () => {
  it("separates recalled items from changes and applies add (atta 3 + 2 = 5)", async () => {
    stubGemini(
      JSON.stringify({
        recalledItems: [
          { productId: "P001", quantity: 6 },
          { productId: "P002", quantity: 3 },
          { productId: "P003", quantity: 2 },
        ],
        changes: [{ productId: "P002", quantity: 2, operation: "add" }],
        clarification: null,
      }),
    );
    const result = await draftOrder({ ...baseArgs, message: "same as last week, plus 2 kg atta" });
    expect(result.items).toEqual([
      { productId: "P001", quantity: 6 },
      { productId: "P002", quantity: 5 },
      { productId: "P003", quantity: 2 },
    ]);
    expect(result.clarification).toBeNull();
  });

  it("applies set and remove changes", async () => {
    stubGemini(
      JSON.stringify({
        recalledItems: [
          { productId: "P001", quantity: 6 },
          { productId: "P002", quantity: 3 },
        ],
        changes: [
          { productId: "P001", quantity: 2, operation: "set" },
          { productId: "P002", quantity: 1, operation: "remove" },
        ],
        clarification: null,
      }),
    );
    const result = await draftOrder(baseArgs);
    expect(result.items).toEqual([{ productId: "P001", quantity: 2 }]);
  });

  it("rejects invalid JSON", async () => {
    stubGemini("not json at all");
    await expect(draftOrder(baseArgs)).rejects.toBeInstanceOf(AiDraftError);
  });

  it("rejects schema-invalid output", async () => {
    stubGemini(
      JSON.stringify({
        recalledItems: [{ productId: "P001", quantity: "6" }],
        changes: [],
        clarification: null,
      }),
    );
    await expect(draftOrder(baseArgs)).rejects.toBeInstanceOf(AiDraftError);
  });

  it("rejects unknown catalogue products", async () => {
    stubGemini(
      JSON.stringify({
        recalledItems: [{ productId: "P999", quantity: 1 }],
        changes: [],
        clarification: null,
      }),
    );
    await expect(draftOrder(baseArgs)).rejects.toBeInstanceOf(AiDraftError);
  });

  it("rejects http failures", async () => {
    stubGemini("{}", false);
    await expect(draftOrder(baseArgs)).rejects.toBeInstanceOf(AiDraftError);
  });
});
