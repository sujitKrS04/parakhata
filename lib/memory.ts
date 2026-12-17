/**
 * All Geniffy calls live here (AGENTS.md rule 1). Server-only: the SDK reads
 * GENIFFY_API_KEY from the environment. Nothing in this file may run in client code.
 *
 * Memory design: Option B (see docs/GENIFFY_FINDINGS.md) — one Geniffy space per
 * shop and customer, plus a project label on every write as defence in depth.
 * `spaceFor` and `labelsFor` are the only option-dependent places.
 */
import { Geniffy, GeniffyError } from "geniffy";
import type { Labels, Source } from "geniffy";

export type MemorySourceStatus = Source["status"];
export type RecallStatus = "found" | "empty" | "syncing" | "error";

export interface RecallResult {
  status: RecallStatus;
  text?: string;
  requestId?: string;
}

export interface RememberResult {
  sourceId: string;
  status: MemorySourceStatus;
}

export interface FoundMemory {
  memoryId: number;
  text: string;
  sourceId: string | null;
  status: string;
}

export interface CorrectResult {
  memoryId: number;
  corrected: boolean;
  sourceId: string;
}

export interface ContextForResult {
  text: string;
  empty: boolean;
  memories: FoundMemory[];
}

// One shared client per process (docs/setup.md). Created lazily so importing
// this module never throws when the key is absent; calls then fail as errors.
let client: Geniffy | null = null;
function getClient(): Geniffy {
  client ??= new Geniffy();
  return client;
}

/** Option B space name: shop_<shopId>__cust_<customerId>. */
export function spaceFor(shopId: string, customerId: string): string {
  return `shop_${shopId}__cust_${customerId}`;
}

/** Project label written on every add for this customer. */
export function labelsFor(customerId: string): Labels {
  return { project: `customer_${customerId}` };
}

function memFor(shopId: string, customerId: string): Geniffy {
  return getClient().space(spaceFor(shopId, customerId));
}

function requestIdOf(err: unknown): string | undefined {
  return err instanceof GeniffyError ? err.requestId : undefined;
}

/** Log ids and the X-Request-ID only — never message text or memory content. */
function logError(operation: string, shopId: string, customerId: string, err: unknown): void {
  const requestId = requestIdOf(err);
  const detail = err instanceof Error ? err.message : String(err);
  console.error(
    `[geniffy] ${operation} failed shop=${shopId} customer=${customerId} requestId=${requestId ?? "-"} ${detail}`,
  );
}

/**
 * Recall context for one customer via briefing inside their own space.
 * Empty briefing -> "empty", unless a source is still learning -> "syncing".
 * API errors -> "error" with the X-Request-ID. Never falls back to Turso.
 */
export async function recall(
  shopId: string,
  customerId: string,
  cue: string,
): Promise<RecallResult> {
  const mem = memFor(shopId, customerId);
  try {
    const text = await mem.briefing({ project: labelsFor(customerId).project, cue });
    if (text.trim().length > 0) {
      return { status: "found", text };
    }
    const sources = await mem.sources.list({ labels: labelsFor(customerId), limit: 50 });
    const stillLearning = sources.sources.some(
      (s) => s.status === "reading" || s.status === "waiting",
    );
    return { status: stillLearning ? "syncing" : "empty" };
  } catch (err) {
    logError("recall", shopId, customerId, err);
    return { status: "error", requestId: requestIdOf(err) };
  }
}

/**
 * Save one shopkeeper-confirmed fact. Callers must only pass confirmed facts —
 * never drafts, model replies or guesses (AGENTS.md rule 6).
 */
export async function remember(
  shopId: string,
  customerId: string,
  text: string,
): Promise<RememberResult> {
  const mem = memFor(shopId, customerId);
  try {
    const source = await mem.memories.add({ text, labels: labelsFor(customerId) });
    return { sourceId: source.id, status: source.status };
  } catch (err) {
    logError("remember", shopId, customerId, err);
    throw err;
  }
}

/**
 * Find a learned memory (numeric id) by search text, for correct().
 * Label-filtered search first, then a paged list scan. Returns null if none.
 */
export async function findMemory(
  shopId: string,
  customerId: string,
  query: string,
): Promise<FoundMemory | null> {
  const mem = memFor(shopId, customerId);
  try {
    const hits = await mem.search(query, { labels: labelsFor(customerId), limit: 20 });
    const tokens = query.toLowerCase().split(/\s+/).filter((t) => t.length > 2);
    const best = hits.reduce<(typeof hits)[number] | undefined>((winner, hit) => {
      if (!winner) return hit;
      const score = (text: string) =>
        tokens.filter((t) => text.toLowerCase().includes(t)).length;
      return score(hit.text) > score(winner.text) ? hit : winner;
    }, undefined);
    if (best) {
      return {
        memoryId: best.id,
        text: best.text,
        sourceId: best.source?.id ?? null,
        status: best.status,
      };
    }
    for await (const memory of mem.memories.iterate({ labels: labelsFor(customerId) })) {
      if (memory.text.toLowerCase().includes(query.toLowerCase())) {
        return {
          memoryId: memory.id,
          text: memory.text,
          sourceId: memory.source?.id ?? null,
          status: memory.status,
        };
      }
    }
    return null;
  } catch (err) {
    logError("findMemory", shopId, customerId, err);
    throw err;
  }
}

/** Retire a wrong memory; the replacement is learned from a new source. */
export async function correct(
  shopId: string,
  customerId: string,
  memoryId: number,
  text: string,
): Promise<CorrectResult> {
  const mem = memFor(shopId, customerId);
  try {
    const result = await mem.memories.correct(memoryId, text);
    return { memoryId: result.id, corrected: result.corrected, sourceId: result.source.id };
  } catch (err) {
    logError("correct", shopId, customerId, err);
    throw err;
  }
}

/** Wait until a source is learned (or failed/timed out); returns its true status. */
export async function waitForSource(
  shopId: string,
  customerId: string,
  sourceId: string,
  opts?: { timeoutMs?: number; intervalMs?: number },
): Promise<MemorySourceStatus> {
  const mem = memFor(shopId, customerId);
  try {
    const source = await mem.sources.wait(sourceId, opts);
    return source.status;
  } catch (err) {
    logError("waitForSource", shopId, customerId, err);
    throw err;
  }
}

/**
 * Prompt-ready context for one customer (backing GET /customers/[id]/memory).
 * `empty` is true when nothing stored bears on the question; `text` then says
 * so in words (Geniffy behaviour) — callers must surface that, not invent facts.
 */
export async function contextFor(
  shopId: string,
  customerId: string,
  question: string,
  opts?: { limit?: number },
): Promise<ContextForResult> {
  const mem = memFor(shopId, customerId);
  try {
    const result = await mem.contextFull(question, {
      labels: labelsFor(customerId),
      limit: opts?.limit,
    });
    return {
      text: result.context,
      empty: result.empty,
      memories: result.memories.map((m) => ({
        memoryId: m.id,
        text: m.text,
        sourceId: m.source?.id ?? null,
        status: m.status,
      })),
    };
  } catch (err) {
    logError("contextFor", shopId, customerId, err);
    throw err;
  }
}

/** Forget one customer's whole space. Irreversible. */
export async function forgetCustomer(shopId: string, customerId: string): Promise<void> {
  try {
    await getClient().forgetSpace(spaceFor(shopId, customerId));
  } catch (err) {
    logError("forgetCustomer", shopId, customerId, err);
    throw err;
  }
}

/**
 * Forget every space belonging to a shop (Option B: one space per customer, so
 * enumerate by prefix). Returns how many spaces were forgotten.
 */
export async function forgetShop(shopId: string): Promise<number> {
  const prefix = `shop_${shopId}__cust_`;
  try {
    const rows = await getClient().spaces();
    const mine = rows.filter((r) => r.space.startsWith(prefix));
    for (const row of mine) {
      await getClient().forgetSpace(row.space);
    }
    return mine.length;
  } catch (err) {
    logError("forgetShop", shopId, "-", err);
    throw err;
  }
}
