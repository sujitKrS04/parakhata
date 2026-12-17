# Geniffy spike findings (Phase 1 gates G1–G4 evidence)

Date: 2026-12-17. SDK: `geniffy@0.8.0` (installed). Sources: installed SDK type
definitions (`node_modules/geniffy/dist/index.d.ts`), `https://api.geniffy.com/v1/openapi.json`
(58 paths), and real API calls from `scripts/spike.ts` plus one temporary follow-up
probe (deleted after recording here). All spike spaces were `pkspike_*_<runId>` /
`pkprobe_*_<runId>` throwaway spaces; every one was erased with `forgetSpace` at the
end of each run (`CLEANUP … ok` for all). Synthetic data only.

Raw spike result: 19 checks — 14 PASS, 5 FAIL. Every FAIL is a briefing behaviour
under Option A (one space per shop, customers split by `project` label); every
label-filtered or space-scoped read behaved exactly.

## Exact TS SDK signatures (geniffy@0.8.0)

```ts
new Geniffy(opts?: ClientOptions)            // apiKey defaults to GENIFFY_API_KEY; region "in" default
client.space(space: string | number): Geniffy // bound client; blank/invalid ( >128 chars or bad chars) throws
client.forgetSpace(space: string | number): Promise<void>
client.spaces(): Promise<SpaceRow[]>          // {space, sources, memories, last_added_at}
client.briefing(opts?: { project?: string; cue?: string; budgetChars?: number }): Promise<string>
client.briefingFull(opts?: { project?: string; cue?: string; budgetChars?: number }): Promise<Briefing>
client.context(question: string, opts?: { limit?; kind?; withSources?; labels?: LabelFilter }): Promise<string>
client.contextFull(question: string, opts?: { limit?; kind?; withSources?; labels?: LabelFilter }): Promise<ContextResult>
client.search(q: string, opts?: { limit?; kind?; labels?: LabelFilter }): Promise<Memory[]>
memories.add(input: AddInput): Promise<Source>
memories.correct(id: number, text: string): Promise<{ id: number; corrected: boolean; source: Source }>
memories.list(opts?: { kind?; limit?; cursor?; labels?: LabelFilter }): Promise<MemoryPage>
memories.iterate(opts?: { kind?; pageSize?; labels?: LabelFilter }): AsyncGenerator<Memory>
memories.get(id: number): Promise<MemoryDetail>   // { memory, history }
memories.delete(id: number): Promise<void>
sources.list(opts?: { limit?; cursor?; labels?: LabelFilter }): Promise<SourcePage>
sources.get(ref: string | { externalId: string }): Promise<Source>
sources.delete(ref: SourceLookup): Promise<void>
sources.deleteLabelled(labels: LabelFilter, opts?: { keep?: Iterable<string> }): Promise<number>
sources.wait(id: string, opts?: { timeoutMs?: number; intervalMs?: number }): Promise<Source>
```

`AddInput = string | { text: string; title?; saidAt?; externalId?; labels?: Labels; timezone? }
| { url: string; ... } | { messages: ChatMessage[]; ... }`, where
`Labels = Record<string, string>` and `LabelFilter = Record<string, string | string[]>`.

Errors: `GeniffyError.requestId` carries the response’s `X-Request-ID`. Subclasses:
`AuthenticationError`, `NotFoundError`, `BadRequestError`, `RateLimitError`,
`UsageLimitError` (402), `InternalServerError`, `APIConnectionError`.

Method-name differences from `docs/setup.md` (Python): TS is `forgetSpace` (not
`forget_space`), `memories.list` (not `list_memories`), `client.space(id)` bound
clients (not calling memory methods on the root client).

## Q1. `memories.add` — plain text and labels

- Plain string works: `add("On 2026-12-13, customer … owes Rs 111.")` → `Source`
  `{id:"4c61ffd1…", kind:"note", status:"reading", labels:{}}`.
- Options object works: `add({ text, labels: { project: "customer_C001" } })` →
  source returned with `labels:{"project":"customer_C001"}` persisted verbatim.
  A string input has nowhere to put labels — labelled writes must use the object form.
- `{ messages: [{role:"user", content}], labels }` form also works and persists labels.
- A fresh source starts as `status:"reading"`.

## Q2. Briefing with `project` filter — DOES IT ISOLATE CUSTOMERS? No.

Shop space with labelled customers C001 (Rahul, rice, Rs 450 due) and C002
(Priya, sugar, Rs 650 due), all learned:

- `briefing({project:"customer_C001", cue:"What did Rahul order…?"})` returned
  Rahul’s facts first, then **“Priya owes Rs 650 on her order”** and the unlabelled
  note in the same facts list. FAIL both ways, and also with a Priya cue under
  `project:"customer_C001"` (identical foreign tail).
- `briefingFull({project:"customer_C001", cue})` — the structured `memories[]`
  itself contains C002-sourced memories (`srcLabels={"project":"customer_C002"}`).
  So the leak is in the data, not just the rendered string. With no cue,
  `briefingFull` returned `memories: 0` and no foreign facts.
- Interpretation: `briefing`’s `project` scopes the project’s state (“now”)
  section; cue-relevant facts are drawn from the whole space regardless of label.
- By contrast, label-filtered reads isolate exactly, both directions:
  `contextFull(q, {labels:{project:"customer_C002"}})` contained no Rahul/rice;
  `search(q, {labels})` returned only that customer’s memories.

## Q3. Two shops, two spaces — no leakage

Shop B space (`customer_C001` Rahul, quinoa, Rs 777) briefing contained only
shop-B facts; shop A briefing contained no quinoa/777. **Spaces are a hard
isolation boundary in both directions.** PASS.

## Q4. Learning: `sources.wait` / polling, statuses, timing

- `Source.status`: `"reading" | "learned" | "failed" | "waiting"` (SDK type and
  OpenAPI enum agree). Observed transition on every polled source: `reading -> learned`.
- Polling `sources.get` every 2 s after add: learned in **10.9–17.9 s** across
  7 sources (facts learned: 2–8 per note).
- `sources.wait(id, {timeoutMs})` on a fresh add resolved `learned` in **9.7 s**
  in one call (server holds the request; OpenAPI `GET /v1/sources/{id}?wait=` caps
  the hold at 50 s server-side).
- Mapping to our `memory_events` statuses: `reading`/`waiting` → `syncing`,
  `learned` → `ready`, `failed` → `failed`; `pending` is our pre-add/aspirational
  state only. Never fabricate `ready` before `learned` is observed.

## Q5. Learned memory id vs source id

- `Memory.id` is a **number** (e.g. `21000`); `Source.id` is a **string**
  (e.g. `"3a2b294a…"`). They are different ids in different shapes. Never assume
  source id == memory id (AGENTS.md was right).
- Discovery that works, label-filtered: `memories.list({labels:{project:"customer_C001"}})`
  → `total=6`, ids newest-first; `search("Rahul rice", {labels})` → same memories
  best-first. Each `Memory.source?.id` points back to the originating source id,
  and `memories.get(id)` returns `{memory, history}` with the source sentence (`quote`).

## Q6. `memories.correct(memoryId, text)`

- Target snapshot found by label-filtered list: `#21027 "Meena (C003) owed Rs 450…"`.
- `correct(21027, "As of 2026-12-13, customer Meena (C003) owes Rs 250.")` →
  `{id:21027, corrected:true, source:{id:"7c8be01e…", status:"reading"}}`.
- Old memory afterwards: `get(21027).memory.status === "struck"` (retired) ✓.
- **Replacement source has `labels: {}` — the project label is NOT carried over.**
  Consequences measured: label-filtered `list` for C003 no longer contains the
  Rs 250 memory; label-filtered `contextFull` for C003 returned only
  “Meena is customer C003.” (`has250=false`). Unfiltered search finds the Rs 250
  memory (`#21029`, source labels `{}`), and unfiltered `briefing` shows
  “Meena owes Rs 250” within ~6 s. So `correct()` works, but its replacement is
  invisible to every label-scoped read — fatal for Option A recall and for gate T8.
- There is no SDK method to re-label an existing source: **NOT AVAILABLE**.

## Q7. Forget

- `forgetSpace(space)` resolves; immediately afterwards `briefing` on that space
  returned `""` and `spaces()` no longer lists the space. Exact and immediate. ✓
- One customer inside a shop space: `sources.deleteLabelled({project:"customer_C001"})`
  returned `1`; immediately afterwards label-filtered `list` total 0, `search` 0 hits,
  `contextFull` `empty=true`; the other customer’s memories were intact (total 5). ✓
  for facts/search/context.
- Caveat: in spike run 1, a `briefing()` string read seconds after `deleteLabelled`
  still showed the deleted customer’s “Where things stand” state section, while in
  the follow-up probe `briefingFull` after deletion showed no trace. Briefing’s
  derived state sections are not as immediately consistent as facts. Another reason
  not to build recall/forget semantics on `briefing`.
- `memories.delete(id)` also works per memory (list total 5 → 4 in probe).
- A dedicated `forgetCustomer`-style SDK method: **NOT AVAILABLE** — compose from
  `forgetSpace` (Option B) or `sources.deleteLabelled` + `memories.delete` (Option A).

## Q8. `context()` speed, empty behaviour, empty briefing

- Empty space: `briefing({cue})` returns exactly `""` (length 0, ~0.3 s).
  `contextFull` → `{empty:true, used:0, memories:[]}` (~0.24 s) with context text
  “There is nothing stored about this yet. Say so rather than guessing.” — the same
  sentence `context()` returns. `context()` is never empty by design.
- Populated, label-filtered `contextFull` in a two-customer shop space: correct
  customer only, `empty:false`, ~2.2 s.
- Rule 5 implication: an empty briefing is `""` — treat as `empty`, never backfill
  from Turso. Use `contextFull.empty` when a boolean is needed.

## Decision: Option B — one space per shop and customer

`spaceFor(shopId, customerId) = "shop_<shopId>__cust_<customerId>"`, with the
`project: "customer_<id>"` label still written on every add (harmless, and keeps
label-filtered reads available inside the space).

| Gate | Option A (label in shop space) | Option B (space per customer) |
|---|---|---|
| G2 isolation | **FAIL via briefing** (foreign names/items/amounts both ways, cross-cue, unlabelled leaks). Passes only if recall abandons briefing for `contextFull`/`search`. | **PASS** — spaces are hard boundaries (Q3); briefing cannot reach another customer. |
| G3 `correct()` | Replacement loses label → invisible to label-scoped recall (Q6). | **PASS** — scoping is the space; labels irrelevant. T8-safe. |
| G4 forget customer | `deleteLabelled` works for facts, but briefing state lag observed (Q7). | **PASS** — `forgetSpace` exact + immediate. |
| G1 round trip | PASS | PASS |
| Alignment | Fights the SDK’s grain (briefing semantics). | Matches official Path 1 guidance: one space per end user. |

Option A could be salvaged only by (a) replacing briefing-recall with
label-filtered `contextFull` everywhere and (b) replacing `correct()` with
delete-and-re-add-labelled — i.e. abandoning both mechanisms AGENTS.md prescribed,
with the unlabelled-replacement trap waiting for anyone who forgets. The evidence
does not justify that fragility. **Recommendation: Option B**, implemented in
`lib/memory.ts` (`spaceFor`/`labelsFor` are the only option-dependent places, as
designed). Cost accepted: one Geniffy space per customer, and `forgetShop` must
enumerate `spaces()` by prefix.

## Implications carried into `lib/memory.ts`

- `recall()` uses `briefing` inside the customer’s own space (now safe), maps
  `""` → `empty`, errors → `error` with X-Request-ID; `syncing` is reported only
  when the briefing is empty but a source is still `reading`/`waiting` (observed,
  never fabricated).
- `remember()` always writes the object form with `labelsFor(customerId)`.
- `findMemory()` = label-filtered `search`, falling back to paged `list`.
- `correct()` returns the new source id; callers should `waitForSource` on it.
- All failures log operation + shop/customer ids + X-Request-ID, never message text.

## Finalisation addendum (2026-12-17, after the spike)

Option B is final, simplified further: **no labels or project filters are used
anywhere** — isolation comes from spaces only (the defence-in-depth label above
was dropped; it bought nothing once each customer has their own space).
`forgetShop` matches the exact prefix `shop_<shopId>__`. Shop-wide views (daily
list, dues) come from Turso; memory views are per customer. Sync status is
decided by the app from Turso `memory_events`: if the customer has pending or
syncing events, the app reports `syncing` instead of `empty` (status only —
never order history as a recall substitute).
