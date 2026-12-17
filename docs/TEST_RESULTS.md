# Test results

Date: 2026-12-18. Branch: `feat/backend` (Part −1/0 on `main` at `a9203af`; hardening
and deployment checks in this document's commit). All suites run with
`npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

## Headline results

- **Full test suite: 84/84 passed** (9 files), 0 lint errors, typecheck clean, production build succeeds.
- **G2 + G5 isolation suite run twice: PASS / PASS** (2026-12-18, ~35s each run).
- **E2E pipeline test passes** (seed → draft "plus 2 kg atta" → confirm → repeat → Rs 200 payment → corrected snapshot stored, ledger due Rs 1,230).
- **Secrets scan: clean** (see below). No key material in client bundles or git history.
- **Vercel deployment: blocked on account login** (see Deployment).

## Suites breakdown

| File | Covers |
|---|---|
| `lib/memory.test.ts` | G1 round trip, G2 isolation, G3 `correct()`, G4/G5 forget + prefix, space naming |
| `lib/api-stubs.test.ts` | Real catalogue/customers/profile, cross-shop 404, body/query shop-id ignored, tampered cookie 401 |
| `lib/calculations.test.ts` | T5 numbers (Rs 900/Rs 450 → Rs 450; +Rs 200 → Rs 250), draft row does not move balance |
| `lib/ai.test.ts` | Groq strict-schema request shape, add/set/remove application, invalid JSON/schema/unknown-product rejection, 429 kind+requestId, `<memory>` prompt tagging, price-field stripping, reminder drafting + 429 |
| `lib/drafts.test.ts` | T1 recall→context→model ordering (spies), T2 empty/error with requestId, T3 rejections, syncing on unfinished event, confirm transaction + double-confirm single order, T4 failed-save→retry |
| `lib/payments.test.ts` | T6 duplicate key counts once, overpayment/zero rejected, T8 correction to Rs 250 in next recall, queued-correction retry after snapshot learns |
| `lib/phase5.test.ts` | Part 0 stale-due warning (unblocked), missing-item clarification, T9 repeats, T10 reminder/daily/deliver, promise-to-memory, forget-then-empty draft, memory view, cross-shop 404s |
| `lib/hardening.test.ts` | T11 prompt injection (injected message + injected memory text cannot change catalogue pricing/totals/ledger), T12 unauthenticated matrix (15 routes 401), shop-id in body/query/header ignored, cross-shop 404 matrix, drafts+reminder rate limits (429 on 21st), bounded failed-event retry (attempts<3 retried on profile load, attempts=3 stays failed) |
| `lib/e2e.test.ts` | Full chain above on real Geniffy with throwaway shop + temp DB (see limitation note) |

## Known limitation found during hardening

Chained snapshot corrections (450 → 1350 → 1150 across confirm+payment) surface in
briefing/context ranking nondeterministically: the corrected amount fact always lands
in Geniffy (stored snapshot row `ready` with its real memory id, verified by source),
but briefing may keep presenting the intermediate figure for a long time. Single
corrections surface reliably (T8/G3 pass consistently). The ledger (Turso SUM) is
authoritative throughout, and a stale recalled due now warns via `warnings[]` instead
of blocking, which is the designed mitigation. The e2e test therefore asserts the
stored correction fact + ledger as hard evidence and treats briefing surfacing as
best-effort after a bounded poll.

## Secrets scan (2026-12-18)

- Client bundles (`.next/static` after production build): **0 files** match
  `GENIFFY_API_KEY`, `GROQ_API_KEY`, `TURSO_`, `SESSION_SECRET`, `gnf_live_`, or `gsk_`.
- Server bundles (`.next/server`): env var **names only** appear (2 files each for
  `GENIFFY_API_KEY`/`GROQ_API_KEY` `process.env` references); no values are bundled.
- Git history (`git log --all -S <pattern> --oneline`, commit lists only):
  `gnf_live_` 0 commits, `gsk_` 0 commits, Turso JWT header prefix 0 commits.
- Result: **no leaked secrets found; no rotation required by this scan.**
  (Values were never printed during the scan; counts and filenames only.)

## Gemini removal

Grep for `gemini` (case-insensitive) over `lib/`, `app/`, `scripts/`, `AGENTS.md`,
`TEST_PLAN.md`, `DESIGN.md`, `.env.example`: **clean**. Remaining mentions are only in
untouched historical material (`docs/setup.md`, buildathon setup text).

## Deployment (Vercel)

- CLI check `vercel whoami`: **not logged in** (`login_required`). No token is available
  in this environment, so project creation, env-var setting and the live-URL manual
  gate could not be run from here. **Required from the account owner:**
  1. `vercel login` (browser approval) or create a token at vercel.com/account/tokens.
  2. Import this repo as a Vercel project (or `vercel link` with the CLI).
  3. Set env vars (Production + Preview): `GENIFFY_API_KEY`, `GROQ_API_KEY`,
     `GROQ_MODEL`, `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `DEMO_LOGIN_EMAIL`,
     `DEMO_LOGIN_PASSWORD`, `SESSION_SECRET`, `SEED_DEMO_SHOP_ID` — dashboard only,
     never committed.
  4. Deploy production, then run the manual gate on the live URL:
     login → Inbox repeat order → confirm → wait ready → repeat again → payment →
     forget (on a throwaway customer/shops as appropriate), comparing with local.
  5. Run `npm run demo:reset` against the shared remote DB and confirm Rahul is Rs 450.
- Function limits checked against current Vercel docs (2026-12-11): Hobby max duration
  300s, Pro max 800s. All routes here cap at **60s** (`maxDuration` on drafts/confirm/
  payments/promises/reminder/memory/forget; 30s on daily/deliver/memory-events), which
  fits every plan. No route waits for Geniffy learning in the request path: drafts
  refresh is status-only, confirm/payment/promise Geniffy saves run in `after()`
  (bounded waits; refresh/retry completes anything cut off), and the client polls
  memory-events to `ready`/`failed`. Live-URL differences from local: none verified yet
  (blocked above) — local live checks against the same remote Turso/Geniffy/Groq
  services passed in Phases 3–5.
