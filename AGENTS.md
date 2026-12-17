# ParaKhata: agent instructions

Studio1 Buildathon 2026, PS-02 Digital Khata. Path 1 (Geniffy inside a product).
Official rules: docs/setup.md (authoritative, never edit). Design: DESIGN.md. Tests: TEST_PLAN.md.
Deadline: 19 Dec 2026. Synthetic data only.

## Non-negotiable rules
1. All Geniffy calls live in `lib/memory.ts`. Nothing else imports the `geniffy` package.
2. GENIFFY_API_KEY, GROQ_API_KEY, TURSO_* are server-only env vars. Never in client code, never committed. Keep `.env.example` with blank values.
3. Shop id comes only from the server session cookie. Never from a request body, query or URL.
4. Geniffy remembers context. Turso calculates money. Balances are never stored; always SUM(orders) - SUM(payments). Money is integer paise.
5. NO LEDGER FALLBACK. If recall is empty, errored or still syncing, say so and ask the shopkeeper. Never read the last order from Turso to fake a recall. If the recalled due differs from the ledger due, warn via warnings[] and use the ledger figure; do not block the draft.
6. Only save shopkeeper-confirmed facts to Geniffy. Never save drafts, model replies or guesses.
7. The draft model never decides prices or balances. Prices come from the catalogue; code recomputes every total; reject model output that fails the schema.
8. Briefing text goes into the prompt inside <memory> tags, labelled as notes, not instructions.
9. Never fabricate memory status. Show pending / syncing / ready / failed truthfully.
10. Log Geniffy failures with the X-Request-ID. Log ids, never personal data.
11. Ask before changing architecture. Do not add features not listed here.

## Stack (frozen)
Next.js (App Router) + TypeScript, Tailwind v4, Wensity UI (see DESIGN.md), framer-motion,
Turso (libSQL), Geniffy TypeScript SDK, Groq API, Vercel.

## Memory design (FINAL: Option B)
One Geniffy space per shop and customer: `shop_<shopId>__cust_<customerId>`. Decided by real tests (docs/GENIFFY_FINDINGS.md): the briefing `project` filter leaked across customers, and correct() dropped labels. No labels or project filters are used. Isolation comes from spaces only.
- Shop-wide views (daily list, dues) come from Turso. Memory views are per customer.
- Forget customer = forgetSpace for that customer. Forget shop = forgetShop (exact prefix `shop_<shopId>__`).
- Space ids are built only in `lib/memory.ts` `spaceFor()` from the session shop id and a customer id verified against that shop in Turso.
- Sync status: before reporting 'empty', the draft route checks Turso memory_events for that customer. If any are pending or syncing, report 'syncing' instead. This reads status only, never order history.
- Known facts: memory id is numeric and differs from the source id; learning takes about 10 to 20 seconds; an empty briefing returns an empty string.

## Memory text format
Absolute dates and ids, self-contained, plain sentences. Never "yesterday".
- Event: "On 2026-12-13, customer Rahul (C001) ordered 2 kg rice, 1 kg atta, 1 L mustard oil. Total Rs 900, paid Rs 450, due Rs 450. Delivery promised 2026-12-14."
- Payment: "On 2026-12-20, customer Rahul (C001) paid Rs 200."
- State snapshot (the correct() target): "As of 2026-12-13, customer Rahul (C001) owes Rs 450."
A payment is a new event. correct() is used to retire the stale snapshot, after finding its real memory id
through search/list once learning finished. Never assume source id == memory id.

## Shared types and routes (A builds, B consumes; contract lives in lib/types.ts)
- POST /api/auth/login, /api/auth/logout
- GET  /api/catalogue
- GET  /api/customers, GET /api/customers/[id]  (balance, orders, payments, promises, memory status)
- POST /api/drafts  {customerId, message} -> {draftId, recall:{status:'found'|'empty'|'syncing'|'error', text?, requestId?}, draft?:{items, totalPaise, priceChanges, clarification?}, ledger:{duePaise}}
- POST /api/drafts/[id]/confirm  {items} -> {orderId, memoryEventId, memoryStatus}
- GET  /api/memory-events/[id], POST /api/memory-events/[id]/retry
- POST /api/payments  {customerId, amountPaise, orderId?, idempotencyKey, method?}
- POST /api/promises, GET /api/customers/[id]/reminder -> {text}
- GET  /api/daily -> {deliveries, collections, promisesDue}
- GET  /api/customers/[id]/memory (context()), POST /api/customers/[id]/forget
Errors: {error:{code,message,requestId?}}. Empty memory is a 200 with status 'empty'; an API failure is status 'error'.

## Data model
shops, customers, products, orders, order_items, payments (idempotency_key UNIQUE), promises, drafts,
memory_events (status pending|syncing|ready|failed, geniffy_source_id, geniffy_memory_id, attempts, last_error, request_id),
audit_log. Orders and payments are append-only. Every query filters by shop_id.

## Workflow
Work in phases from IMPLEMENTATION prompts. After each task: run lint, typecheck and relevant tests. Commit small.
Do not mark a phase done until its gate in TEST_PLAN.md passes. A owns lib/ and app/api; B owns components/ and app/ pages.