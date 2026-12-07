# 08 — Testing Strategy

Sources: `docs/README.md` (stack: Vitest or Jest), AGENTS rule 6 (tests per feature, `tests/` mirrors source), `docs/04-system-architecture.md` §3.4/§3.9/§5, `docs/03-domain-rules.md` §5.2 (overlap fixture set), `docs/05-database-design.md` §5/§6 (allocation + expiry protocol), `docs/02-user-roles-and-flows.md` (failure paths), `docs/07-security-threat-model.md` §6, ADR-0003/0004/0006/0007/0008.
Scope: Backend and Frontend test layers, environments, data, and release gates. No test code in this document — it is the plan each feature doc must specialize (AGENTS 1).

Principles:

1. **Pyramid**: many fast deterministic unit tests, fewer integration tests against a real replica set, few API tests, minimal E2E — but every layer exists.
2. **Real where it matters**: seat allocation, expiry, and money logic are tested against a **real MongoDB replica set** (SC-004) — fake DBs cannot prove the unique-index/transaction invariants (ADR-0003).
3. **Fakes where allowed**: services take injected repositories and an in-memory `FakeGateway` (ADR-0007 §3) so unit tests never touch the network.
4. **Deterministic time**: all expiry/time tests use the single configured clock (`src/lib/config`, docs/05 §5.4) — no `sleep`-based waiting.
5. **Mirrored layout**: `tests/` mirrors `src/` at the repo root — one suite for both halves (API tests on node, UI tests on jsdom) (AGENTS 6).
6. Every feature ships **happy path + validation failure + authorization failure** tests (AGENTS 6); this document adds the cross-feature and non-functional suites.

## 1. Test levels

| Level | What it proves | Tool | Environment | Trigger |
| --- | --- | --- | --- | --- |
| Unit | Domain logic: state machines, fare math, overlap predicate, policy checks, Zod schemas | Vitest | none (in-process, fakes) | every save / PR |
| Integration | Repositories, transactions, unique indexes, TTL/sweeper jobs against real Mongo | Vitest | single-node replica set (CI container, SC-004) | every PR |
| API | Full pipeline (requestId → rateLimit → session → permission → Zod → controller): status codes, envelopes, error codes, idempotency, CSRF | Vitest + supertest | app + test DB | every PR |
| E2E | Critical user journeys through the real Next.js UI + API | Playwright | full stack + `FakeGateway` (sandbox gateway for pre-release) | merge to main / nightly |
| Security | Authz matrix, BOLA, CSRF, mass assignment, leak assertions, webhook forgery | Vitest (+ proposed ZAP baseline) | app + test DB | every PR |
| Performance | Latency/throughput of search, availability, booking write path | k6 | staging-like, seeded volume | nightly + pre-release |
| Concurrency | Race correctness: last-seat, cancel-vs-confirm, duplicate refunds | Vitest (parallel requests) + k6 | real replica set | every PR (small), nightly (large) |

## 2. Tooling and justification (AGENTS 7)

| Tool | Purpose | Justification |
| --- | --- | --- |
| **Vitest** | unit, integration, API, security, concurrency suites | Already the chosen runner in `docs/README.md`; in-process with TS/ESM, no extra transform stack |
| **supertest** | HTTP assertions against the Express app without binding a port | Only practical way to drive the real middleware pipeline (ADR-0006 §2) in tests; tiny, no alternative in Vitest |
| **Playwright** | browser E2E | Only mature option for Next.js App Router E2E; one tool covers Chromium/Firefox/WebKit |
| **k6** | performance + large concurrency runs | Standalone binary — **not** an npm dependency; scripts live outside app code; supports thresholds/CI exit codes |
| **Hand-rolled fakes** (`FakeGateway`, fake repositories) | isolate services | Required by ADR-0007 §3 / docs/04 §3.4; avoids mock-framework dependencies |
| **CI Mongo container** | single-node replica set | SC-004 requires a replica set for transactions; one service container, no library |
| Coverage: Vitest v8 provider | coverage reporting | Built into the chosen runner — no new dependency |
| Proposed: `npm audit` + OWASP ZAP baseline | dependency + smoke DAST | Complements the manual security suite (docs/07 §6); gate status pending **MQ-055** |

Rejected: Jest (equivalent, pick one — README allows either; Vitest is the default), Cypress (heavier, duplicates Playwright), Testcontainers libraries (a CI service container suffices), record/replay HTTP mocks (they hide contract drift that supertest + the OpenAPI contract should catch).

## 3. Test data and fixtures

**Canonical dataset** (seeded per test run, isolated per suite):

- Stations: `DHK, TNG, JASH, CTG, COX` with the doc-03 §5.2 worked example — route **R-1** (5 stops, dense seq 1..5, monotonic offsets), train with coach `B` and seat `B12` (plus a second coach for multi-coach cases).
- Journeys: one `SALES_OPEN` journey on a fixed serviceDate with a known fare table (integer minor units, BDT).
- Overlap fixture set: the **P-1…P-5 table** from docs/03 §5.2 — the mandated exhaustive fixture set (docs/04 §5).
- Users: `passenger-a`, `passenger-b`, `support`, `admin` (passwords policy-compliant), covering all three roles of the docs/02 matrix.
- Bookings: one per state in the docs/03 §7 machine (including `CANCEL_REQUESTED`, `EXPIRED`, terminal states) for projection/transition tests.
- Payments: driven by `FakeGateway` scripts: `success`, `decline`, `payer-cancel`, `amount-mismatch`, `duplicate-ipn`, `late-ipn`, `gateway-unreachable`.

**Rules:**

- Money always integer minor units; no floats in any fixture (docs/03 §1.4).
- Time: tests inject/advance the shared clock for hold expiry, reconciliation `nextAt`, idempotency-key TTL (24 h, docs/05 §3.9), and sweeper runs (30 s cadence, docs/04 §3.9) — never real-time waits.
- No real PII: synthetic names/IDs only; PAN-like strings banned from fixtures (PM-032 — none ever exist).
- Isolation: each suite seeds its own database namespace and cleans up; tests never share state across files.
- Seed tooling lives under `tests/fixtures/` (test-only, never shipped).

## 4. Layer definitions

### 4.1 Unit tests (fast, no I/O)

- **Domain services**: booking state transitions (legal → allowed, illegal → `409 INVALID_STATE_TRANSITION`, BR-040), payment state machine (BR-050…056), refund caps (BR-065), fare computation (BR-056), OD legality `fromSeq < toSeq` (BR-020).
- **Overlap predicate**: exhaustive over the P-1…P-5 table including the touching-interval case `[1,3)+[3,5)` (BR-023, E-01).
- **Schemas (ADR-0004)**: every Zod request schema — valid, boundary, and hostile inputs (unknown fields, oversized arrays, negative money, bad enums).
- **Error mapping (ADR-0008)**: repository error classes → taxonomy codes/status; message display-safety (no stack/PII fragments).
- **Projection**: internal status → passenger `statusDisplay` (BR-045: `CANCEL_REQUESTED` never leaks).

### 4.2 Integration tests (real replica set)

- **Allocation protocol** (docs/05 §5.3): transactional insert of leg rows + booking; duplicate `uniq_leg` → whole transaction aborts, **no partial documents survive**; idempotency-key retry returns the original PNR (BR-035).
- **Overlap at DB level**: overlapping `[1,3)` + `[2,4)` inserts rejected by the unique index; non-overlapping back-to-back accepted.
- **Conditional updates**: confirm (`status=PENDING_PAYMENT + holdExpiresAt>now`), cancel/release transaction — stale actors match zero documents (BR-040/041/042).
- **Expiry**: lazy check marks expired holds unusable even when rows still exist; sweeper job transitions `PENDING_PAYMENT → EXPIRED` + deletes legs; sweeper **skips** bookings whose payment is `AWAITING_GATEWAY` with future `nextAt` (BR-052, docs/05 §6.1).
- **Indexes behave as designed**: `by_leg` availability reads, `(userId, createdAt)` "my bookings", partial expiry index used by the sweeper.
- **Retention TTLs**: sessions and `idempotencyKeys` expiry honored (clock-advanced where possible; TTL monitor behavior asserted only where CI tolerates its ~60 s granularity).

### 4.3 API tests (full pipeline, supertest)

Assert the **contract**: status code + envelope + stable error `code` (ADR-0008), for every operation in `docs/api/openapi.yaml`:

- Happy path per endpoint (with `Idempotency-Key` where required).
- Validation failure → `422 VALIDATION` with `fields[]` for each required field/enum/length rule.
- Authentication failure → `401 UNAUTHENTICATED` / `SESSION_EXPIRED` (expired session cookie, suspended account → `403 ACCOUNT_SUSPENDED`).
- Authorization failure → `403 FORBIDDEN` per role matrix row (docs/02 §3).
- Idempotency: same key + same body → original resource + `Idempotency-Replayed: true`; same key + different body → `409 DUPLICATE_IDEMPOTENCY_KEY`.
- CSRF: state-changing cookie request without `X-CSRF-Token` → rejected (ADR-0005 §4).
- Rate limits: exceeded login/search → `429 RATE_LIMITED` with `Retry-After` (WF-002 F3).
- Workflow failure paths from docs/02: duplicate email `409`, seat conflict `409 SEAT_TAKEN` (with fresh availability in `error.details`), fare change `409 FARE_CHANGED`, departed trip `409 TRIP_DEPARTED`, support refund over limit `403 REFUND_LIMIT_EXCEEDED`, generic `404` with no existence hints (WF-009 F1).
- Webhook contract: `POST /payments/ipn` — form-encoded parse, `200` on duplicate with no state change, `429` rate-limited, `503` when validation API unreachable.

### 4.4 End-to-end tests (Playwright, thin set)

Critical journeys only (one path per happy workflow, failures covered at API level):

1. Register → login → search → select seats → book → pay (`FakeGateway` success) → ticket with PNR visible.
2. Login → my bookings → cancel within window → seats released → refund record visible as in-progress.
3. Hold expiry journey: book → advance clock past TTL → booking shows expired → seat rebookable by second user.
4. Admin: create train → create route → publish journey → journey appears in search.
5. Support: lookup booking by PNR → masked payment view → assisted cancel → audit entry visible to admin.
6. Guest can search but is redirected to login on booking (A1/A2 assumptions).

Payment E2E against the **SSLCommerz sandbox** (once MQ-044 delivers credentials) runs pre-release only; all PR runs use `FakeGateway`.

### 4.5 Security tests

Automated subset of docs/07-security-threat-model.md §6 runs in CI on every PR:

1. Authz matrix: allowed role and ≥1 denied role per route → `403` + audit entry.
2. BOLA: passenger A on passenger B's booking/payment/refund → `403`/`404`, never `200`.
3. Mass assignment: `role`/`status` in profile update → rejected/stripped.
4. Webhook: forged success payload → not confirmed; replayed IPN → single state change; amount mismatch → freeze; late IPN → freeze not confirm (all via `FakeGateway`).
5. Leak assertions: error bodies contain no stack/PII; logs contain no password, NID, PAN, gateway secrets.
6. Proposed gate: dependency audit + ZAP baseline (status pending **MQ-055**).

### 4.6 Performance tests (k6, staging-like data)

Scenarios (thresholds pending **MQ-040** NFR targets; until defined, the gate is "no errors + baseline recorded"):

| Scenario | Endpoint | Shape |
| --- | --- | --- |
| Search hot path | `GET /search/journeys` | steady read load, seeded multi-corridor data |
| Availability read | `GET /journeys/{id}/availability` | steady load on one popular journey (leg-index read, docs/03 §5.3) |
| Booking write | `POST /bookings` | ramp with mixed idempotent retries; watch transaction contention |
| My-bookings list | `GET /bookings` | cursor pagination at depth |
| Webhook burst | `POST /payments/ipn` | burst of duplicate callbacks — must stay idempotent under load |

Data volume must approximate projections (seats × legs × journeys, docs/05 §7 / **MQ-051**). Record p50/p95/p99 and error rate as the baseline; regression >20% over baseline (proposed) fails the run.

### 4.7 Concurrency tests

- **Last-seat race** (scenario 5.1 below): parallel identical requests, repeated N=20 times per run (proposed) — any single inconsistency fails the suite.
- Multi-seat, multi-leg transaction race: two different OD requests sharing one leg → exactly one wins.
- **Cancel vs payment-confirm race**: one conditional-update winner; loser follows its failure path (BR-040) — no double state.
- **Duplicate refund race**: two simultaneous refund requests → one refund record (BR-066).
- **Idempotency race**: same `Idempotency-Key` fired twice concurrently → one booking (unique index arbitrates).
- Large nightly variant via k6: many virtual users on one journey's last seats; invariant checked afterwards in DB (exactly one `CONFIRMED` holder per leg).

## 5. Critical scenario designs

### 5.1 Two users booking the last available seat

- **Layers**: API (supertest, parallel) + integration (real replica set) + k6 nightly variant.
- **Setup**: journey with exactly one free seat for OD `[i,j)` on coach `B`.
- **Steps**: two authenticated passengers submit `POST /bookings` for that seat simultaneously (parallel promises); repeat 20×.
- **Expected**: exactly one `201` with PNR; the other `409 SEAT_TAKEN` including fresh availability in `error.details` (WF-004 F2); DB afterwards: exactly one booking, one leg row per occupied leg, loser's transaction left **no** partial documents; loser can immediately rebook an offered alternate seat.
- **Refs**: BR-030/031, docs/05 §5.3, E-07/E-19.

### 5.2 Overlapping and non-overlapping allocations

- **Layers**: unit (predicate) + integration (index truth).
- **Setup**: seat `B12`, route R-1; the P-1…P-5 fixture table.
- **Steps**: unit — assert `conflict(A,B)` for every pair, including touching intervals (legal); integration — insert `P-1 [1,3)` then attempt `P-3 [2,4)` (must fail on unique index), then `P-2 [3,5)` (must succeed); verify back-to-back case and the `by_leg` availability output (free S1→S2 ≠ free S1→S4, E-02).
- **Expected**: no false blocks (back-to-back legal), no false allows (overlap rejected), availability is OD-specific (BR-022/023/025).
- **Refs**: docs/03 §5.1/§5.2, docs/04 §5.

### 5.3 Expired booking holds

- **Layers**: unit + integration + E2E.
- **Setup**: booking `PENDING_PAYMENT`, `holdExpiresAt = now + TTL` (MQ-008 default 10 min), legs `HELD`.
- **Steps**: (a) advance clock past TTL → attempt confirm (payment verify) → must fail; attempt cancel/read → behaves as `EXPIRED`; (b) run sweeper job → status `EXPIRED`, legs deleted, seat bookable by another user; (c) **late IPN after expiry** → freeze (`UNKNOWN`/flagged), never `CONFIRMED`, legs locked (BR-052); (d) sweeper skips bookings with payment `AWAITING_GATEWAY` + future `nextAt`; (e) E2E shows expired booking and rebookable seat.
- **Expected**: no resurrection (conditional predicate), no leaked seats even if sweeper is skipped (lazy check, E-18), no silent release of a paid-late booking.
- **Refs**: BR-032/033/034/052, docs/05 §6.

### 5.4 Failed payments

- **Layers**: unit (state machine) + API + integration.
- **Setup**: `PENDING_PAYMENT` booking, payment initiated, `FakeGateway` script per case.
- **Cases**: gateway **decline** → payment `VERIFIED_FAILED`, booking stays `PENDING_PAYMENT`, retry offered (WF-005 F1); **payer cancel** → `CANCELLED_BY_PAYER`, hold countdown continues (F2); **gateway unreachable** at initiation → `502/503 GATEWAY_UNAVAILABLE`, no state change; **client claims success** (redirect without verification) → booking must **not** confirm (BR-050); **amount mismatch** → `AMOUNT_MISMATCH` freeze, booking unpaid, admin-visible (BR-054); hold expiry while on gateway → per 5.3(c).
- **Expected**: only `validate()` success with amount/currency equality confirms; every failure leaves a consistent, documented state with no seat leak.
- **Refs**: BR-050/051/054, WF-005 F1–F4, ADR-0007 §4.

### 5.5 Duplicate payment callbacks

- **Layers**: unit + integration + API (webhook route) + concurrency.
- **Setup**: `FakeGateway` emits the same IPN twice (and a cross-payment replay attempt).
- **Steps**: deliver identical callback twice → assert first advances state, second returns `200` with `duplicate: true` and **no** state change; attempt to replay a valid callback carrying another payment's `gatewayTxnId` → rejected; DB: one `callbacks[]` entry per accepted digest, unique `gatewayTxnId` holds; run callback burst under k6 → still exactly one transition.
- **Expected**: idempotent by `gatewayTxnId`, first-wins, audit entry on duplicate (BR-053, E-09).
- **Refs**: BR-051/053, docs/05 §3.7.

### 5.6 Unauthorized booking access

- **Layers**: API + security suite (+ one E2E negative).
- **Setup**: passenger A owns booking B1; passenger B, support, admin, and anonymous actors hold sessions.
- **Steps**: B → `GET /bookings/{B1}` → `403`/`404` (never `200`, never existence hints); anonymous → `401`; support → allowed only via `/support/*` (PM-014) with **masked** payment fields asserted absent (PM-032); passenger → `/support/*` → `403`; support/admin → `POST /bookings` → `403` (PM-011 is Passenger-only); passenger → refund endpoints → `403`; denied privileged actions produce audit entries; BOLA sweep over payments/refunds/users ids too.
- **Expected**: matrix row-for-row (docs/02 §3), ownership predicate enforced server-side (AGENTS 5), no data-disclosure difference between "wrong id" and "missing id".
- **Refs**: PM-006/011/012/014/015/030/031/032, ADR-0005 §2, docs/07 T-03.

## 6. Environments and pipeline

| Environment | Contents | Used by |
| --- | --- | --- |
| dev | local single-node replica set (SC-004), `FakeGateway` | unit, integration, API, security |
| CI | containerized replica set, ephemeral DB per run, coverage report | same suites as gate |
| staging | full stack (Next.js + API + Mongo), `FakeGateway`; sandbox gateway when MQ-044 lands | E2E, performance, pre-release security |
| prod-like | seeded volume per MQ-051 projections | nightly k6 |

CI stages (each a gate): `typecheck (strict) → lint → unit → integration → API → security → coverage → E2E (merge/nightly) → k6 smoke (nightly) → k6 full (pre-release)`.
Failure policy: **no retry-as-pass** — a flaky test is a defect; quarantining requires an issue with an owner and does not bypass release criteria for critical suites.

## 7. Release criteria (proposed thresholds — final numbers pending MQ-040 NFRs)

A release may ship only when **all** hold:

1. **Feature completeness**: every shipped feature has its `docs/features/<feature>.md` test plan executed — happy path, validation failure, authorization failure — green (AGENTS 6).
2. **All CI stages green** on the release commit: strict typecheck, lint, unit, integration, API, security, E2E. Zero skipped tests in critical suites.
3. **Coverage (proposed)**: ≥85% line coverage of `modules/**/services`; **100% transition coverage** of booking, payment, and refund state machines; every docs/02 §3 matrix row exercised at least once.
4. **Concurrency**: last-seat suite passes 20/20 repetitions with the invariant checked in the DB; any single double-sell is an automatic release blocker.
5. **Security**: docs/07 §6 suite green; no new high/critical dependency advisories (scanning cadence MQ-055); no PII/stack leakage in sampled error responses.
6. **Performance**: within MQ-040 targets when defined; until then, k6 smoke passes with recorded baseline and no regression >20% vs previous baseline (proposed).
7. **Defects**: zero open critical/high defects; medium defects have owner + target release; no open release-blocker issues in payments/seat-inventory areas.
8. **Contract sync**: `docs/api/openapi.yaml` matches implemented routes (MQ-047) and the matching feature doc is updated in the same change (AGENTS 1/8).

Definition of done for a feature = feature doc + implementation + tests above + this strategy's applicable gates (AGENTS 6).

## 8. Traceability

| Critical scenario | Unit | Integration | API | E2E | Perf/Concurrency | Rules |
| --- | --- | --- | --- | --- | --- | --- |
| Last-seat race | dup-key mapping | transaction abort | 201 vs 409 | 5.1 journey | k6 burst | BR-030/031, E-07 |
| Overlap legality | P-1…P-5 exhaustive | unique index | — | — | — | BR-023/025, E-01/E-02 |
| Expired holds | transition + predicate | sweeper + lazy check | 409 HOLD_EXPIRED | journey 3 | clock-driven | BR-032/033/052, E-18 |
| Failed payments | state machine | conditional confirm | 502/503 + codes | journey 1 (decline script) | — | BR-050/054, WF-005 |
| Duplicate callbacks | idempotency fn | unique txn id | webhook 200 dup | — | webhook burst | BR-053, E-09 |
| Unauthorized access | projection no-leak | — | matrix sweep | journey 5 negative | — | PM-006/011–015/030–032, docs/07 T-03 |

## 9. Open requirements (MQ)

Carried: **MQ-040** NFR targets (performance thresholds) · **MQ-044** gateway sandbox credentials (real-payment E2E) · **MQ-047** OpenAPI contract (API test source of truth) · **MQ-048/049** retention (TTL test expectations) · **MQ-051** volume projections (perf data volume) · **MQ-055** vulnerability scanning cadence.
New: **MQ-058** supported browser/device matrix for E2E (proposed: latest two versions of Chromium/Firefox/WebKit).
