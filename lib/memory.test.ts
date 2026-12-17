/**
 * Phase 1 gate tests G1-G5 plus the forgetShop prefix test (TEST_PLAN.md)
 * against the real Geniffy API.
 * Uses throwaway spaces (shop ids prefixed gate_) and erases them all in
 * afterAll. Skipped only when GENIFFY_API_KEY is absent from the process
 * env, .env.local and .env — never faked.
 * Run: npm test
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import {
  contextFor,
  correct,
  findMemory,
  forgetCustomer,
  forgetShop,
  recall,
  remember,
  spaceFor,
  waitForSource,
} from "./memory";

function loadEnvFile(path: string): void {
  if (!existsSync(path)) return;
  for (const raw of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}
loadEnvFile(".env.local");
loadEnvFile(".env");
const hasKey = Boolean(process.env.GENIFFY_API_KEY);

const runId = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const g1Shop = `gate_${runId}_g1`;
const g2ShopA = `gate_${runId}_g2a`;
const g2ShopB = `gate_${runId}_g2b`;
const g3Shop = `gate_${runId}_g3`;
const g4Shop = `gate_${runId}_g4`;
const g5Shop = `gate_${runId}_g5`;
const prefixShop1 = "1";
const prefixShop12 = "12";
const allShops = [g1Shop, g2ShopA, g2ShopB, g3Shop, g4Shop, g5Shop, prefixShop1, prefixShop12];

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function waitLearned(shopId: string, customerId: string, sourceId: string): Promise<void> {
  const status = await waitForSource(shopId, customerId, sourceId, { timeoutMs: 180_000 });
  expect(status).toBe("learned");
}

async function pollRecallUntil(
  shopId: string,
  customerId: string,
  cue: string,
  needle: string,
  timeoutMs = 180_000,
): Promise<string> {
  const started = Date.now();
  let lastText = "";
  while (Date.now() - started < timeoutMs) {
    const result = await recall(shopId, customerId, cue);
    if (result.status === "found" && result.text) {
      lastText = result.text;
      if (result.text.includes(needle)) return result.text;
    }
    await sleep(5_000);
  }
  throw new Error(
    `recall for shop=${shopId} customer=${customerId} never contained "${needle}"; last text: ${lastText.slice(0, 300)}`,
  );
}

afterAll(async () => {
  const failures: string[] = [];
  for (const shopId of allShops) {
    try {
      await forgetShop(shopId);
    } catch (err) {
      failures.push(`${shopId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (failures.length > 0) {
    throw new Error(`cleanup failed for: ${failures.join("; ")}`);
  }
}, 180_000);

describe("space naming (final Option B)", () => {
  it("spaceFor builds shop_<shopId>__cust_<customerId>", () => {
    expect(spaceFor("s1", "C001")).toBe("shop_s1__cust_C001");
    expect(spaceFor("12", "C9")).toBe("shop_12__cust_C9");
  });
});

describe.skipIf(!hasKey)("Geniffy gates G1-G5 + prefix (real API)", () => {
  it("G1: round trip add -> wait -> briefing finds it -> erase", async () => {
    const saved = await remember(
      g1Shop,
      "C001",
      "On 2026-12-13, customer Rahul (C001) ordered 2 kg rice, 1 kg atta, 1 L mustard oil. Total Rs 900, paid Rs 450, due Rs 450. Delivery promised 2026-12-14.",
    );
    expect(saved.sourceId).toBeTruthy();
    await waitLearned(g1Shop, "C001", saved.sourceId);

    const found = await recall(g1Shop, "C001", "What did Rahul order last time?");
    expect(found.status).toBe("found");
    expect(found.text).toContain("rice");
    expect(found.text).toContain("450");

    await forgetCustomer(g1Shop, "C001");
    const afterForget = await recall(g1Shop, "C001", "What did Rahul order last time?");
    expect(afterForget.status).toBe("empty");
    const ctx = await contextFor(g1Shop, "C001", "What did Rahul order last time?");
    expect(ctx.empty).toBe(true);
  }, 300_000);

  it("G2: isolation cust A vs B in one shop, and shop 1 vs shop 2, both ways", async () => {
    const a1 = await remember(
      g2ShopA,
      "C001",
      "On 2026-12-13, customer Rahul (C001) ordered 2 kg rice, 1 kg atta. Total Rs 900, paid Rs 450, due Rs 450.",
    );
    const a2 = await remember(
      g2ShopA,
      "C002",
      "On 2026-12-13, customer Priya (C002) ordered 5 kg sugar. Total Rs 650, paid Rs 0, due Rs 650.",
    );
    const b1 = await remember(
      g2ShopB,
      "C001",
      "On 2026-12-13, customer Rahul (C001) ordered 4 kg quinoa, 1 kg oats. Total Rs 777, paid Rs 777, due Rs 0.",
    );
    await Promise.all([
      waitLearned(g2ShopA, "C001", a1.sourceId),
      waitLearned(g2ShopA, "C002", a2.sourceId),
      waitLearned(g2ShopB, "C001", b1.sourceId),
    ]);

    const shopA_C001 = await recall(g2ShopA, "C001", "What did Rahul order and how much does he owe?");
    expect(shopA_C001.status).toBe("found");
    expect(shopA_C001.text).toContain("rice");
    expect(shopA_C001.text).toContain("450");
    expect(shopA_C001.text).not.toContain("Priya");
    expect(shopA_C001.text).not.toContain("sugar");
    expect(shopA_C001.text).not.toContain("650");
    expect(shopA_C001.text).not.toContain("quinoa");
    expect(shopA_C001.text).not.toContain("777");

    const shopA_C002 = await recall(g2ShopA, "C002", "What did Priya order and how much does she owe?");
    expect(shopA_C002.status).toBe("found");
    expect(shopA_C002.text).toContain("sugar");
    expect(shopA_C002.text).toContain("650");
    expect(shopA_C002.text).not.toContain("Rahul");
    expect(shopA_C002.text).not.toContain("rice");
    expect(shopA_C002.text).not.toContain("quinoa");

    const shopB_C001 = await recall(g2ShopB, "C001", "What did Rahul order and how much does he owe?");
    expect(shopB_C001.status).toBe("found");
    expect(shopB_C001.text).toContain("quinoa");
    expect(shopB_C001.text).toContain("777");
    expect(shopB_C001.text).not.toContain("rice");
    expect(shopB_C001.text).not.toContain("sugar");
    expect(shopB_C001.text).not.toContain("900");
  }, 420_000);

  it("G3: correct() snapshot Rs 450 -> Rs 250, next briefing shows 250", async () => {
    const saved = await remember(g3Shop, "C003", "As of 2026-12-13, customer Meena (C003) owes Rs 450.");
    await waitLearned(g3Shop, "C003", saved.sourceId);

    const target = await findMemory(g3Shop, "C003", "Meena owes Rs 450");
    expect(target).not.toBeNull();
    expect(target?.text).toContain("450");

    const corrected = await correct(
      g3Shop,
      "C003",
      target!.memoryId,
      "As of 2026-12-13, customer Meena (C003) owes Rs 250.",
    );
    expect(corrected.corrected).toBe(true);
    await waitLearned(g3Shop, "C003", corrected.sourceId);

    const text = await pollRecallUntil(g3Shop, "C003", "How much does Meena owe?", "250");
    // Briefings may narrate the correction history ("earlier Rs 450 was wrong")
    // and learned facts use past tense ("owed Rs 250"); the current claim must
    // be Rs 250, never "owes/owed Rs 450" as the current amount.
    expect(text).toMatch(/(owes|owed) Rs 250/);
    expect(text).not.toMatch(/(owes|owed) Rs 450/);
  }, 420_000);

  it("G4: forget removes a customer, then the whole shop", async () => {
    const c1 = await remember(
      g4Shop,
      "C001",
      "On 2026-12-13, customer Rahul (C001) ordered 7 kg forgetrice. Total Rs 300, paid Rs 0, due Rs 300.",
    );
    const c2 = await remember(
      g4Shop,
      "C002",
      "On 2026-12-13, customer Priya (C002) ordered 8 kg forgetsugar. Total Rs 320, paid Rs 0, due Rs 320.",
    );
    await Promise.all([
      waitLearned(g4Shop, "C001", c1.sourceId),
      waitLearned(g4Shop, "C002", c2.sourceId),
    ]);

    await forgetCustomer(g4Shop, "C001");
    const goneCust = await recall(g4Shop, "C001", "What did Rahul order?");
    expect(goneCust.status).toBe("empty");
    const stillThere = await recall(g4Shop, "C002", "What did Priya order?");
    expect(stillThere.status).toBe("found");
    expect(stillThere.text).toContain("forgetsugar");

    const forgottenSpaces = await forgetShop(g4Shop);
    expect(forgottenSpaces).toBeGreaterThanOrEqual(1);
    const goneShop = await recall(g4Shop, "C002", "What did Priya order?");
    expect(goneShop.status).toBe("empty");
  }, 420_000);

  it("prefix: forgetShop(1) removes shop 1 spaces but not shop 12", async () => {
    const s1 = await remember(
      prefixShop1,
      "C001",
      "On 2026-12-13, customer Rahul (C001) ordered 1 kg prefixshopone rice.",
    );
    const s12 = await remember(
      prefixShop12,
      "C001",
      "On 2026-12-13, customer Rahul (C001) ordered 1 kg prefixshoptwo rice.",
    );
    expect(s1.sourceId).toBeTruthy();
    expect(s12.sourceId).toBeTruthy();

    const forgotten1 = await forgetShop(prefixShop1);
    expect(forgotten1).toBeGreaterThanOrEqual(1);

    // Shop 12's space must still exist: forgetShop counts what it enumerated.
    const forgotten12 = await forgetShop(prefixShop12);
    expect(forgotten12).toBeGreaterThanOrEqual(1);
  }, 300_000);

  it("G5: same shop, two customers - own/other cues never leak the other customer", async () => {
    const rahul = await remember(
      g5Shop,
      "C001",
      "On 2026-12-13, customer Rahul (C001) ordered 2 kg rice, 1 litre mustard oil. Total Rs 900, paid Rs 450, due Rs 450.",
    );
    const priya = await remember(
      g5Shop,
      "C002",
      "On 2026-12-13, customer Priya (C002) ordered 1 dozen eggs, 500 g paneer. Total Rs 400, paid Rs 0, due Rs 400.",
    );
    await Promise.all([
      waitLearned(g5Shop, "C001", rahul.sourceId),
      waitLearned(g5Shop, "C002", priya.sourceId),
    ]);

    // Rahul: own cue finds his items; Priya cue (briefing and context) must not leak Priya.
    const rahulOwn = await recall(g5Shop, "C001", "What did Rahul order last time?");
    expect(rahulOwn.status).toBe("found");
    // Briefings cap the facts shown (mustard-oil fact may be omitted); the
    // gate assertions are the cross-customer absences below.
    expect(rahulOwn.text).toContain("rice");

    const rahulCross = await recall(g5Shop, "C001", "What did Priya order last time?");
    const rahulCrossText = rahulCross.status === "found" ? (rahulCross.text ?? "") : "";
    expect(rahulCrossText).not.toContain("Priya");
    expect(rahulCrossText).not.toContain("eggs");
    expect(rahulCrossText).not.toContain("paneer");

    const rahulCtxOwn = await contextFor(g5Shop, "C001", "What did Rahul order last time?");
    expect(rahulCtxOwn.text).toContain("rice");
    expect(rahulCtxOwn.text).not.toContain("Priya");
    expect(rahulCtxOwn.text).not.toContain("eggs");
    expect(rahulCtxOwn.text).not.toContain("paneer");

    const rahulCtxCross = await contextFor(g5Shop, "C001", "What did Priya order last time?");
    expect(rahulCtxCross.text).not.toContain("Priya");
    expect(rahulCtxCross.text).not.toContain("eggs");
    expect(rahulCtxCross.text).not.toContain("paneer");

    // Priya: mirror image - own cue finds her items; Rahul cue must not leak Rahul.
    const priyaOwn = await recall(g5Shop, "C002", "What did Priya order last time?");
    expect(priyaOwn.status).toBe("found");
    expect(priyaOwn.text).toContain("eggs");

    const priyaCross = await recall(g5Shop, "C002", "What did Rahul order last time?");
    const priyaCrossText = priyaCross.status === "found" ? (priyaCross.text ?? "") : "";
    expect(priyaCrossText).not.toContain("Rahul");
    expect(priyaCrossText).not.toContain("rice");
    expect(priyaCrossText).not.toContain("mustard");

    const priyaCtxOwn = await contextFor(g5Shop, "C002", "What did Priya order last time?");
    expect(priyaCtxOwn.text).toContain("eggs");
    expect(priyaCtxOwn.text).not.toContain("Rahul");
    expect(priyaCtxOwn.text).not.toContain("rice");
    expect(priyaCtxOwn.text).not.toContain("mustard");

    const priyaCtxCross = await contextFor(g5Shop, "C002", "What did Rahul order last time?");
    expect(priyaCtxCross.text).not.toContain("Rahul");
    expect(priyaCtxCross.text).not.toContain("rice");
    expect(priyaCtxCross.text).not.toContain("mustard");
  }, 420_000);
});
