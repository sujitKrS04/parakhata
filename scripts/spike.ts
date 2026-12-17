/**
 * Phase 1 Geniffy isolation spike (TEST_PLAN gates G1-G4 evidence gathering).
 *
 * Run:  npx -y tsx scripts/spike.ts     (or: node scripts/spike.ts on Node >= 22.13)
 * Env:  GENIFFY_API_KEY from the process env, else .env.local, else .env.
 *       The key value is never printed or logged.
 *
 * Writes ONLY to throwaway spaces named pkspike_*_<runId> and erases every
 * one of them in a finally block. Synthetic data only.
 * Exit codes: 0 = spike completed and cleanup succeeded (individual PASS/FAIL
 * checks are findings, not crashes), 1 = cleanup failure or unexpected error,
 * 2 = GENIFFY_API_KEY missing.
 */
import { existsSync, readFileSync } from "node:fs";
import { Geniffy, GeniffyError } from "geniffy";
import type { Source } from "geniffy";

// ---------------------------------------------------------------- env loading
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

const apiKey = process.env.GENIFFY_API_KEY;
if (!apiKey) {
  console.error(
    "GENIFFY_API_KEY is not set (process env, .env.local and .env checked). Aborting: no real calls can be made without a key.",
  );
  process.exit(2);
}

// ---------------------------------------------------------------- tiny helpers
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function requestIdOf(err: unknown): string | undefined {
  return err instanceof GeniffyError ? err.requestId : undefined;
}
function errText(err: unknown): string {
  const base = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  const rid = requestIdOf(err);
  return rid ? `${base} [X-Request-ID: ${rid}]` : base;
}
function snippet(text: string, n = 700): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n)}...` : t;
}
function has(text: string, needle: string): boolean {
  return text.toLowerCase().includes(needle.toLowerCase());
}

interface Check {
  id: string;
  pass: boolean;
  detail: string;
}
const checks: Check[] = [];
function record(id: string, pass: boolean, detail: string): void {
  checks.push({ id, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"} [${id}] ${detail}`);
}
function note(text: string): void {
  console.log(`NOTE ${text}`);
}

// -------------------------------------------------------------------- the spike
const runId = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const shopA = `pkspike_shopA_${runId}`;
const shopB = `pkspike_shopB_${runId}`;
const shopForget = `pkspike_shopF_${runId}`;
const emptySpace = `pkspike_empty_${runId}`;
const allSpaces = [shopA, shopB, shopForget, emptySpace];

const client = new Geniffy({ apiKey });
const memA = client.space(shopA);
const memB = client.space(shopB);
const memF = client.space(shopForget);
const memEmpty = client.space(emptySpace);

async function pollSource(
  mem: Geniffy,
  sourceId: string,
  label: string,
  timeoutMs = 180_000,
): Promise<{ statuses: string[]; durationMs: number; final: Source | null }> {
  const started = Date.now();
  const seen: string[] = [];
  let final: Source | null = null;
  while (Date.now() - started < timeoutMs) {
    try {
      const s = await mem.sources.get(sourceId);
      final = s;
      if (seen[seen.length - 1] !== s.status) seen.push(s.status);
      if (s.status === "learned" || s.status === "failed") break;
    } catch (err) {
      note(`poll ${label} ${sourceId}: ${errText(err)}`);
      break;
    }
    await sleep(2000);
  }
  const durationMs = Date.now() - started;
  console.log(
    `POLL ${label} source=${sourceId} statuses=${seen.join("->") || "(none)"} final=${final?.status ?? "null"} facts=${final?.facts ?? "?"} durationMs=${durationMs}`,
  );
  return { statuses: seen, durationMs, final };
}

async function pollBriefingUntil(
  mem: Geniffy,
  opts: { project?: string; cue: string },
  needle: string,
  timeoutMs = 180_000,
): Promise<{ text: string; found: boolean; durationMs: number }> {
  const started = Date.now();
  let text = "";
  let found = false;
  while (Date.now() - started < timeoutMs) {
    text = await mem.briefing(opts);
    if (has(text, needle)) {
      found = true;
      break;
    }
    await sleep(5000);
  }
  return { text, found, durationMs: Date.now() - started };
}

let cleanupOk = true;
const forgotten = new Set<string>();

async function main(): Promise<void> {
  // ---------------------------------------------------------- SDK surface (runtime)
  const protoNames = (obj: object): string[] =>
    Object.getOwnPropertyNames(Object.getPrototypeOf(obj)).filter((n) => n !== "constructor");
  console.log("SDK_SURFACE Geniffy.prototype:", protoNames(client).join(", "));
  console.log("SDK_SURFACE memories.prototype:", protoNames(client.memories).join(", "));
  console.log("SDK_SURFACE sources.prototype:", protoNames(client.sources).join(", "));
  console.log(`SPACES shopA=${shopA} shopB=${shopB} shopForget=${shopForget} empty=${emptySpace}`);

  // ------------------------------------------------- 1. adds: plain + labelled
  const plainSource = await memA.memories.add(
    "On 2026-12-13, customer Unlabelled (C999) ordered 9 kg unlabelled dal. Total Rs 111, paid Rs 0, due Rs 111.",
  );
  console.log(
    `ADD plain-string returned source id=${plainSource.id} kind=${plainSource.kind} status=${plainSource.status} labels=${JSON.stringify(plainSource.labels ?? null)}`,
  );

  const srcA1 = await memA.memories.add({
    text: "On 2026-12-13, customer Rahul (C001) ordered 2 kg rice, 1 kg atta, 1 L mustard oil. Total Rs 900, paid Rs 450, due Rs 450. Delivery promised 2026-12-14.",
    labels: { project: "customer_C001" },
  });
  const srcA2 = await memA.memories.add({
    text: "On 2026-12-13, customer Priya (C002) ordered 5 kg sugar, 3 kg wheat flour. Total Rs 650, paid Rs 0, due Rs 650. Delivery promised 2026-12-15.",
    labels: { project: "customer_C002" },
  });
  const srcA3 = await memA.memories.add({
    text: "As of 2026-12-13, customer Meena (C003) owes Rs 450.",
    labels: { project: "customer_C003" },
  });
  const srcB1 = await memB.memories.add({
    text: "On 2026-12-13, customer Rahul (C001) ordered 4 kg quinoa, 1 kg oats. Total Rs 777, paid Rs 777, due Rs 0. Delivery promised 2026-12-14.",
    labels: { project: "customer_C001" },
  });
  const srcF1 = await memF.memories.add({
    text: "On 2026-12-13, customer Rahul (C001) ordered 7 kg forgetrice. Total Rs 300, paid Rs 0, due Rs 300.",
    labels: { project: "customer_C001" },
  });
  const srcF2 = await memF.memories.add({
    text: "On 2026-12-13, customer Priya (C002) ordered 8 kg forgetsugar. Total Rs 320, paid Rs 0, due Rs 320.",
    labels: { project: "customer_C002" },
  });
  for (const [label, s] of [
    ["A/C001 event", srcA1],
    ["A/C002 event", srcA2],
    ["A/C003 snapshot", srcA3],
    ["B/C001 event", srcB1],
    ["F/C001 event", srcF1],
    ["F/C002 event", srcF2],
  ] as const) {
    console.log(
      `ADD labelled ${label} returned source id=${s.id} kind=${s.kind} status=${s.status} labels=${JSON.stringify(s.labels ?? null)}`,
    );
  }
  record("1.add-plain", typeof plainSource.id === "string" && plainSource.id.length > 0, `plain string add -> source id ${plainSource.id}`);
  record("1.add-labelled", srcA1.labels?.project === "customer_C001", `object add with labels persisted: ${JSON.stringify(srcA1.labels ?? null)}`);

  // ------------------------------------- 4. learning: polling statuses + timing
  const polls = await Promise.all([
    pollSource(memA, plainSource.id, "A/plain"),
    pollSource(memA, srcA1.id, "A/C001"),
    pollSource(memA, srcA2.id, "A/C002"),
    pollSource(memA, srcA3.id, "A/C003"),
    pollSource(memB, srcB1.id, "B/C001"),
    pollSource(memF, srcF1.id, "F/C001"),
    pollSource(memF, srcF2.id, "F/C002"),
  ]);
  const allStatuses = [...new Set(polls.flatMap((p) => p.statuses))];
  console.log(`POLL_SUMMARY statusesSeen=${allStatuses.join(",")} durationsMs=${polls.map((p) => p.durationMs).join(",")}`);
  record(
    "4.poll-learned",
    polls.every((p) => p.final?.status === "learned"),
    `all polled sources reached learned; statuses seen: ${allStatuses.join("->")}`,
  );

  // sources.wait() on a fresh messages-form add (also proves messages+labels form)
  const waitStart = Date.now();
  const srcWait = await memB.memories.add({
    messages: [{ role: "user", content: "On 2026-12-16, customer Rahul (C001) paid Rs 100 at shop B." }],
    labels: { project: "customer_C001" },
  });
  const waited = await memB.sources.wait(srcWait.id, { timeoutMs: 180_000 });
  console.log(
    `WAIT messages-form source=${srcWait.id} waitedStatus=${waited.status} durationMs=${Date.now() - waitStart} labels=${JSON.stringify(waited.labels ?? null)}`,
  );
  record("4.sources.wait", waited.status === "learned", `sources.wait resolved with status ${waited.status} in ${Date.now() - waitStart}ms`);

  // ------------------------------------------------- 2/3. briefings: isolation
  const cueRahul = "What did Rahul order last time, and how much does he still owe?";
  const cuePriya = "What did Priya order last time, and how much does she still owe?";

  const briefA1 = await memA.briefing({ project: "customer_C001", cue: cueRahul });
  console.log(`BRIEFING A project=customer_C001 cue=Rahul :: ${snippet(briefA1)}`);
  const briefA2 = await memA.briefing({ project: "customer_C002", cue: cuePriya });
  console.log(`BRIEFING A project=customer_C002 cue=Priya :: ${snippet(briefA2)}`);
  const briefA1PriyaCue = await memA.briefing({ project: "customer_C001", cue: cuePriya });
  console.log(`BRIEFING A project=customer_C001 cue=Priya :: ${snippet(briefA1PriyaCue)}`);
  const briefANone = await memA.briefing({ cue: cueRahul });
  console.log(`BRIEFING A no-project cue=Rahul :: ${snippet(briefANone)}`);
  const briefB1 = await memB.briefing({ project: "customer_C001", cue: cueRahul });
  console.log(`BRIEFING B project=customer_C001 cue=Rahul :: ${snippet(briefB1)}`);

  record(
    "2.A/C001 own",
    has(briefA1, "Rahul") && has(briefA1, "rice") && has(briefA1, "450"),
    "A/C001 briefing has Rahul/rice/450",
  );
  record(
    "2.A/C001 excludes C002",
    !has(briefA1, "Priya") && !has(briefA1, "sugar") && !has(briefA1, "650"),
    "A/C001 briefing excludes Priya/sugar/650",
  );
  record(
    "2.A/C001 excludes unlabelled",
    !has(briefA1, "unlabelled") && !has(briefA1, "111"),
    "A/C001 briefing excludes the unlabelled (no project) note",
  );
  record(
    "2.A/C002 own+excludes C001",
    has(briefA2, "Priya") && has(briefA2, "sugar") && has(briefA2, "650") && !has(briefA2, "Rahul") && !has(briefA2, "rice"),
    "A/C002 briefing (vice-versa direction)",
  );
  record(
    "2.A/C001 cross-cue",
    !has(briefA1PriyaCue, "Priya") && !has(briefA1PriyaCue, "sugar"),
    "A/C001 briefing with a Priya cue still excludes C002",
  );
  console.log(
    `OBSERVE A no-project briefing: hasRahul=${has(briefANone, "Rahul")} hasPriya=${has(briefANone, "Priya")} hasUnlabelled=${has(briefANone, "unlabelled")}`,
  );
  record(
    "3.B/C001 own",
    has(briefB1, "quinoa") && has(briefB1, "777"),
    "B/C001 briefing has quinoa/777",
  );
  record(
    "3.shop isolation",
    !has(briefB1, "rice") && !has(briefB1, "sugar") && !has(briefA1, "quinoa") && !has(briefA1, "777"),
    "no shop1<->shop2 leakage in either direction",
  );

  // ------------------------------------------------------- 8. context + empty
  const ctxStart = Date.now();
  const ctxFullPopulated = await memA.contextFull(cueRahul, { labels: { project: "customer_C001" } });
  const ctxPopulatedMs = Date.now() - ctxStart;
  console.log(
    `CONTEXT_FULL A/C001 ms=${ctxPopulatedMs} empty=${ctxFullPopulated.empty} used=${ctxFullPopulated.used} :: ${snippet(ctxFullPopulated.context, 400)}`,
  );

  const emptyBriefStart = Date.now();
  const emptyBriefing = await memEmpty.briefing({ cue: "What does this customer owe?" });
  const emptyBriefMs = Date.now() - emptyBriefStart;
  console.log(`EMPTY briefing ms=${emptyBriefMs} length=${emptyBriefing.length} :: ${snippet(emptyBriefing, 400) || "(empty string)"}`);

  const emptyCtxStart = Date.now();
  const emptyCtx = await memEmpty.contextFull("What does this customer owe?");
  const emptyCtxMs = Date.now() - emptyCtxStart;
  console.log(
    `EMPTY contextFull ms=${emptyCtxMs} empty=${emptyCtx.empty} used=${emptyCtx.used} memories=${emptyCtx.memories.length} :: ${snippet(emptyCtx.context, 400)}`,
  );
  const emptyCtxStr = await memEmpty.context("What does this customer owe?");
  console.log(`EMPTY context() :: ${snippet(emptyCtxStr, 400)}`);
  record(
    "8.empty-behaviour",
    emptyCtx.empty === true,
    `empty space: briefing length=${emptyBriefing.length} (${emptyBriefMs}ms), contextFull.empty=${emptyCtx.empty} (${emptyCtxMs}ms)`,
  );
  record("8.context-populated", !ctxFullPopulated.empty, `populated contextFull empty=false in ${ctxPopulatedMs}ms`);

  // ------------------------------------------------- 5. learned memory ids
  const searched = await memA.search("Rahul rice", { labels: { project: "customer_C001" }, limit: 10 });
  console.log(
    `SEARCH A/C001 hits=${searched.length} :: ${searched.map((m) => `#${m.id} src=${m.source?.id ?? "?"} "${snippet(m.text, 80)}"`).join(" | ")}`,
  );
  const listed = await memA.memories.list({ labels: { project: "customer_C001" }, limit: 50 });
  console.log(
    `LIST A/C001 total=${listed.total} ids=${listed.memories.map((m) => m.id).join(",")} :: ${listed.memories.map((m) => `"${snippet(m.text, 60)}"`).join(" | ")}`,
  );
  const listedAll = await memA.memories.list({ limit: 50 });
  console.log(`LIST A unfiltered total=${listedAll.total}`);
  const firstId = listed.memories[0]?.id ?? searched[0]?.id;
  let detailInfo = "(no memory found to fetch)";
  if (typeof firstId === "number") {
    const detail = await memA.memories.get(firstId);
    detailInfo = `get(${firstId}) memory.id=${detail.memory.id} source.id=${detail.memory.source?.id ?? "?"} history=${detail.history.length} quote=${snippet(detail.memory.quote ?? "", 80)}`;
    console.log(`GET ${detailInfo}`);
  }
  const memoryIdIsSourceId = searched.some((m) => String(m.id) === srcA1.id);
  record(
    "5.memory-id-discovery",
    searched.length > 0 && listed.total > 0 && typeof firstId === "number",
    `search/list found learned memories; ${detailInfo}`,
  );
  record(
    "5.memory-id != source-id",
    !memoryIdIsSourceId && typeof firstId === "number",
    `memory id is numeric (${String(firstId)}), source id is string (${srcA1.id}); equal=${memoryIdIsSourceId}`,
  );

  // ------------------------------------------------------------- 6. correct()
  const c003List = await memA.memories.list({ labels: { project: "customer_C003" }, limit: 50 });
  const c003Memory = c003List.memories.find((m) => has(m.text, "450"));
  console.log(
    `CORRECT target C003 memories=${c003List.memories.map((m) => `#${m.id} [${m.status}] "${snippet(m.text, 80)}"`).join(" | ") || "(none)"}`,
  );
  if (typeof c003Memory?.id !== "number") {
    record("6.correct", false, "could not find the C003 snapshot memory id via list+labels");
  } else {
    const before = await pollBriefingUntil(memA, { project: "customer_C003", cue: "How much does Meena owe?" }, "450", 30_000);
    console.log(`CORRECT before briefing has450=${before.found} :: ${snippet(before.text, 400)}`);
    const corrected = await memA.memories.correct(c003Memory.id, "As of 2026-12-13, customer Meena (C003) owes Rs 250.");
    console.log(
      `CORRECT result id=${corrected.id} corrected=${corrected.corrected} newSourceId=${corrected.source.id} newSourceStatus=${corrected.source.status}`,
    );
    const after = await pollBriefingUntil(memA, { project: "customer_C003", cue: "How much does Meena owe?" }, "250", 180_000);
    console.log(
      `CORRECT after briefing has250=${after.found} has450=${has(after.text, "450")} waitedMs=${after.durationMs} :: ${snippet(after.text, 500)}`,
    );
    const c003After = await memA.memories.list({ labels: { project: "customer_C003" }, limit: 50 });
    console.log(
      `CORRECT C003 memories after=${c003After.memories.map((m) => `#${m.id} [${m.status}] "${snippet(m.text, 80)}"`).join(" | ")}`,
    );
    record(
      "6.correct-briefing-shows-250",
      corrected.corrected === true && after.found,
      `correct() ok=${corrected.corrected}; briefing then shows 250 (450 still present=${has(after.text, "450")}) after ${after.durationMs}ms`,
    );
  }

  // ------------------------------------------- 7a. forget one customer in a shop
  const briefFBefore = await memF.briefing({ project: "customer_C001", cue: "What did Rahul order?" });
  console.log(`FORGET-CUSTOMER before F/C001 hasForgetrice=${has(briefFBefore, "forgetrice")} :: ${snippet(briefFBefore, 300)}`);
  let deleteLabelledCount = -1;
  try {
    deleteLabelledCount = await memF.sources.deleteLabelled({ project: "customer_C001" });
  } catch (err) {
    console.log(`FORGET-CUSTOMER sources.deleteLabelled threw: ${errText(err)}`);
  }
  console.log(`FORGET-CUSTOMER sources.deleteLabelled returned ${deleteLabelledCount}`);
  const briefFAfter = await memF.briefing({ project: "customer_C001", cue: "What did Rahul order?" });
  const briefF2After = await memF.briefing({ project: "customer_C002", cue: "What did Priya order?" });
  console.log(
    `FORGET-CUSTOMER after: C001 hasForgetrice=${has(briefFAfter, "forgetrice")} :: ${snippet(briefFAfter, 300)}`,
  );
  console.log(
    `FORGET-CUSTOMER after: C002 hasForgetsugar=${has(briefF2After, "forgetsugar")} :: ${snippet(briefF2After, 300)}`,
  );
  record(
    "7.forget-one-customer",
    deleteLabelledCount >= 0 && !has(briefFAfter, "forgetrice") && has(briefF2After, "forgetsugar"),
    `deleteLabelled removed ${deleteLabelledCount} source(s); C001 gone, C002 intact`,
  );

  // per-memory delete as a second mechanism (on a C002 memory in shop F)
  const f2List = await memF.memories.list({ labels: { project: "customer_C002" }, limit: 50 });
  const f2First = f2List.memories[0];
  if (typeof f2First?.id === "number") {
    await memF.memories.delete(f2First.id);
    const f2ListAfter = await memF.memories.list({ labels: { project: "customer_C002" }, limit: 50 });
    console.log(`DELETE-MEMORY deleted #${f2First.id}; C002 list total before=${f2List.total} after=${f2ListAfter.total}`);
    record("7.memories.delete", f2ListAfter.total < f2List.total, `memories.delete(#${f2First.id}) reduced C002 list ${f2List.total} -> ${f2ListAfter.total}`);
  } else {
    record("7.memories.delete", false, "no C002 memory in shop F to delete");
  }

  // ----------------------------------------------------- 7b. forget a whole shop
  await client.forgetSpace(shopB);
  forgotten.add(shopB);
  console.log(`FORGET-SPACE forgetSpace(${shopB}) resolved`);
  let afterForgetBriefing = "";
  try {
    afterForgetBriefing = await memB.briefing({ project: "customer_C001", cue: cueRahul });
    console.log(`FORGET-SPACE briefing after :: ${snippet(afterForgetBriefing, 300) || "(empty string)"}`);
  } catch (err) {
    console.log(`FORGET-SPACE briefing after threw: ${errText(err)}`);
  }
  const spacesAfter = await client.spaces();
  const shopBRow = spacesAfter.find((r) => r.space === shopB);
  console.log(`FORGET-SPACE spaces() row for shopB: ${shopBRow ? JSON.stringify(shopBRow) : "(absent)"}`);
  record(
    "7.forget-shop",
    !has(afterForgetBriefing, "quinoa") && !has(afterForgetBriefing, "777"),
    `after forgetSpace, shop B briefing no longer returns its memories; spaces() row=${shopBRow ? "present" : "absent"}`,
  );
}

async function run(): Promise<void> {
  try {
    await main();
  } catch (err) {
    console.error(`SPIKE ERROR ${errText(err)}`);
    process.exitCode = 1;
  } finally {
    // Erase every test space, whatever happened above.
    for (const space of allSpaces) {
      if (forgotten.has(space)) continue;
      try {
        await client.forgetSpace(space);
        console.log(`CLEANUP forgetSpace(${space}) ok`);
      } catch (err) {
        cleanupOk = false;
        console.error(`CLEANUP forgetSpace(${space}) FAILED: ${errText(err)}`);
      }
    }
    console.log(`CLEANUP complete ok=${cleanupOk}`);
    if (!cleanupOk) process.exitCode = 1;
    const failed = checks.filter((c) => !c.pass);
    console.log(`SUMMARY checks=${checks.length} pass=${checks.length - failed.length} fail=${failed.length}`);
    for (const c of checks) console.log(`SUMMARY ${c.pass ? "PASS" : "FAIL"} [${c.id}] ${c.detail}`);
  }
}

void run();
