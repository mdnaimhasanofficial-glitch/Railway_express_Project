# 09 — Development Roadmap

Status: **Planning only — no implementation is authorized by this document.**
Sources: `docs/README.md`, `docs/02-user-roles-and-flows.md` (WF/PM), `docs/03-domain-rules.md` (BR/E), `docs/04-system-architecture.md`, `docs/05-database-design.md`, `docs/06-ux-specification.md`, all 9 accepted ADRs, `AGENTS.md`.
Baseline: single-package scaffold exists (web `src/app` + API `src/server`); `docs/features/` has `foundation.md` only. Everything below starts from zero.

---

## 1. How to use this document

- **Documentation-first is a phase task, not an afterthought.** Every feature has a `docs/features/<feature>.md` task at the start of its phase (AGENTS rule 1). Code tasks in that phase depend on it.
- Every task has: dependencies, priority, size, acceptance criteria (AC), testing requirements, and a Definition of Done (DoD — defined in §5.1, specialized per task via its AC + tests).
- Open requirements (`MQ-*`) and assumptions (`(A)`) are listed in §9 with the default values to use while they remain open. Tasks marked **[MQ-blocked]** cannot close until the MQ is resolved; they may start behind a config seam.
- Nothing outside this roadmap is to be built (AGENTS rule 12).

## 2. Prioritization framework

Each task is scored on three factors:

| Factor | Meaning | Effect |
| --- | --- | --- |
| **Business value (BV)** | 3 = direct revenue path (search → book → pay), 2 = operational/staff value, 1 = internal/enablement | High BV pulls tasks earlier within phase constraints |
| **Technical dependency (DE)** | Number of downstream tasks/phases blocked; position on the critical path | Blocked-by-all tasks are sequenced first regardless of BV |
| **Risk (RK)** | 3 = high technical or external risk (concurrency, gateway integration, a11y-critical component), 2 = moderate, 1 = low | High-risk tasks are scheduled **early** (fail fast), never deferred to the end |

**Priority bands:**

| Band | Definition |
| --- | --- |
| **P0** | Critical path to a sellable ticket; blocks a phase exit; or high risk that must be retired early |
| **P1** | Required for MVP launch; moderate BV or strong dependency |
| **P2** | Valuable but deferrable within MVP; no phase exit depends on it |
| **P3** | Blocked on an open MQ or explicitly out of MVP — backlog only |

**Sequencing rule:** inside a phase, tasks are ordered by dependency first, then BV, then risk (descending). A P0 task never waits on a P2 task.

## 3. Phase overview & milestones

| Phase | Name | Goal | Key exit milestone |
| --- | --- | --- | --- |
| 0 | Foundation | Repo tooling, shared infra, request pipeline, jobs, CI | **M0** — pipeline + error contract proven end-to-end |
| 1 | Identity | Register/login/sessions/permissions | **M1** — authenticated user can call a permission-gated route |
| 2 | Catalog & search | Master data, journeys, availability reads, guest search | **M2** — guest searches a published journey and sees honest availability |
| 3 | Booking core | Atomic seat allocation, booking creation, holds, wizard UI | **M3** — concurrent bookings never double-sell; hold expires correctly |
| 4 | Payments | SSLCommerz session, IPN/validation, confirmation, ticket | **M4** — paid booking reaches `CONFIRMED`, ticket shown (fake gateway in tests) |
| 5 | Cancellation & refunds | Policy-window cancel, refund execution, retry | **M5** — full cancel → refund lifecycle green |
| 6 | Operations | Support/Admin oversight, admin CRUD screens, dashboards | **M6** — all three roles complete their journeys (doc 02 §6) |
| 7 | Hardening & release | Jobs finalization, security, a11y, perf, E2E | **M7** — MVP release candidate |

```mermaid
flowchart LR
  M0[M0 Foundation] --> M1[M1 Identity]
  M1 --> M2[M2 Search]
  M2 --> M3[M3 Bookable]
  M3 --> M4[M4 Payable]
  M4 --> M5[M5 Cancel/Refund]
  M5 --> M6[M6 Ops]
  M6 --> M7[M7 Release]
```

## 4. Module map

One folder per feature in `src/modules/<feature>/` — server slice per ADR-0002, web UI slice in `ui/`:

| Module | Owns | Primary sources | First phase |
| --- | --- | --- | --- |
| `shared` cross-cutting (`src/server/`, `src/database/`, `src/lib/`; not a feature module) | config, db, errors, logger, middleware, jobs, audit helper, gateway interface | ADR-0003/0006/0008/0009 | 0 |
| `users` | user records, roles, status | doc 05 §3.9, PM-006/007/008 | 1 |
| `auth` | register, login, sessions, `/auth/me`, CSRF, rate limits | ADR-0005, WF-001/002 | 1 |
| `trains` | trains, coach layouts | BR-010…014, WF-008 | 2 |
| `routes` (data owner inside `trains`/schedules work) | stations, routes, versions | BR-001…005 | 2 |
| `schedules` | journeys: publish, snapshots, fares, trip status | BR-005/012/014, doc 05 §3.4 | 2 |
| `search` | OD search over published journeys | WF-003, PM-010 | 2 |
| `seats` | `seatLegs` inventory, availability reads, atomic allocation | BR-023/030/031/036, doc 05 §5 | 2–3 |
| `bookings` | booking creation, PNR, state machine, holds, history | WF-004/006, BR-040…045 | 3 |
| `payments` | gateway sessions, IPN, verification, reconciliation, refunds | WF-005/007, BR-050…066, ADR-0007 | 4–5 |
| `admin/support ops` | oversight, user/role admin, audit queries, dashboard | WF-008/009/010, PM-040…043 | 6 |

UI slices (in `src/modules/<feature>/ui/`): `auth`, `search`, `booking-wizard`, `my-bookings`, `admin-*`, `account`, plus shared `lib/` (api client, i18n, formatters) and `components/` (shadcn primitives).

## 5. Cross-cutting requirements

### 5.1 Definition of Done

**DoD-T — applies to EVERY task in §6.** A task is done only when all items hold:

1. **Doc:** the owning `docs/features/<feature>.md` exists and is approved before code starts; the doc is updated in the same change if behavior shifts (AGENTS 1).
2. **Structure/naming:** files live exactly where `docs/README.md` says; naming follows `AGENTS.md` rule 3; strict TS with no `any`, no unverified casts, no implicit `any`.
3. **Server-side boundary:** any route task validates body/params/session with Zod at the boundary and checks authorization with `requirePermission(PM-*)` (AGENTS 5); UI is never the only gate.
4. **Tests:** tests exist under `tests/` mirroring the source path and cover **happy path, validation failure, authorization failure** (AGENTS 6) plus the task's testing requirements below; all pass.
5. **Gates green:** `lint`, `typecheck`, `test` pass for the affected app(s) in CI; no new dependency without an explicit justification in the change notes (AGENTS 7).
6. **Acceptance:** every AC in the task's row is verified (by test, or by documented manual check for pure-UI tasks).
7. **Scope:** only task-related files changed; no drive-by reformatting or unrelated tweaks (AGENTS 8).
8. **No silent stubs:** any intentionally incomplete behavior is marked with a comment referencing its `MQ-*` blocker — never left as an unmarked placeholder.

**DoD-F — every feature:** all its tasks pass DoD-T; its `docs/features/` doc reflects the shipped behavior (endpoints, states, error codes); traceability row (§11) complete; full test suite green.

**DoD-P — every phase:** phase exit criteria (per §6 heading) met; all feature docs current; full suite green; no open P0 defect; milestone demo recorded in the phase's doc.

### 5.2 Testing requirements (global policy)

| Layer | Requirement |
| --- | --- |
| Backend service units | Fake repositories + fake `PaymentGateway`; pure domain rules (overlap, policy, fare math, state transitions) tested exhaustively |
| Backend route tests | Per route: happy path, 422 validation, 401 unauthenticated, 403 wrong role, 409 conflict paths per doc 02 |
| Repository integration | Against a real single-node replica set (SC-004): unique-index arbitration, transaction commit/rollback, conditional updates |
| Concurrency | Two simultaneous identical allocations → exactly one winner, loser gets `409 SEAT_TAKEN` (BR-030, E-07); double-submit → one PNR (BR-035, E-08) |
| Idempotency | Replay of IPN/callback → single state change (BR-053, E-09); repeated cancel/refund → existing record (BR-066) |
| Fixtures | The overlap table in doc 03 §5.2 (P-1…P-5) and edge cases E-01…E-20 are the mandatory fixture set for seats/bookings |
| Frontend component tests | Error-envelope mapping (doc 06 §4.6 table), validation states (§4.5), money/time formatting from `amountMinor` via `Intl` |
| Accessibility | Automated axe check per screen; keyboard-only test for the seat grid (roving tabindex, arrows, Enter/Space); live-region assertions |
| E2E smoke (Phase 7) | Guest search → register → select seats → passengers → pay (fake gateway) → ticket → cancel → refund, plus each role's 403 gates |

---

## 6. Phases, modules, features, tasks

Columns: **Deps** = task IDs · **BV/DE/RK** = §2 scores (each 1–3) · **Pri** = band · **Size** = S/M/L relative effort.
**DoD for every task = DoD-T (§5.1) + all ACs in its row + all tests in its row.** Rows may add an extra gate.

### Phase 0 — Foundation (milestone M0)

Exit criteria: a request flows requestID → rate-limit → validate → controller → error middleware with the documented envelope; config fails fast; jobs table usable; CI green on both apps.

| ID | Task | Size | Deps | BV/DE/RK | Pri | Acceptance criteria | Testing requirements |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-001 | Write `docs/features/foundation.md` (pipeline, config, errors, jobs, audit) | S | — | 1/3/1 | P0 | Doc covers ADR-0003/0006/0008/0009 decisions with test plan | Doc review only |
| T-002 | API + package bootstrap: root `package.json`, strict `tsconfig`, ESLint/Prettier, Vitest, Express app (`src/server/app.ts`, `src/server/index.ts`) | M | — | 1/3/1 | P0 | `npm run dev:api` boots; `lint/typecheck/test` scripts exist | Smoke test: app assembles without listeners |
| T-003 | Web bootstrap: Next.js App Router under `src/app`, strict TS, Tailwind, shadcn/ui, Vitest + Testing Library | M | — | 1/3/1 | P0 | Renders `/`; test runner executes one component test | Smoke component test |
| T-004 | `src/lib/config`: env read once, Zod-validated at boot, fail fast | S | T-002 | 1/3/1 | P0 | Missing required var → process exits with clear message | Unit: valid/invalid env matrices |
| T-005 | `src/database`: native driver pool, injected handle, replica-set availability check (SC-004) | M | T-002, T-004 | 1/3/2 | P0 | Single pool shared by repositories; boot fails loudly if RS unavailable | Integration test against local RS |
| T-006 | `AppError` taxonomy + central error middleware + envelope `{error:{code,message,fields?,requestId}}` | M | T-002 | 2/3/1 | P0 | Each error class maps to its status (ADR-0008 table); 5xx logs stack, never returns it | Route tests: one per error class; no stack leakage assertion |
| T-007 | Uniform middleware pipeline: requestID → rateLimit → session → authz → Zod validate | M | T-006 | 2/3/2 | P0 | A sample route exercises every stage; `Idempotency-Key` header plumbed (ADR-0006 §4) | Route tests: stage ordering, missing-header behavior |
| T-008 | Structured logger with `requestId`, user id, module; no PII in output | S | T-002 | 1/2/1 | P1 | Log lines are JSON with required fields | Unit: redaction of known PII fields |
| T-009 | Job runner: `jobs` collection, lease, in-process scheduler (ADR-0009) | M | T-005 | 2/3/2 | P1 | Job persists across restart; lease prevents double-run; states PENDING/RUNNING/DONE/FAILED | Unit: claim/lease/retry; crash-recovery test |
| T-010 | `auditLogs` collection + write helper (actor, action, target, reason, requestId) | S | T-005 | 2/2/1 | P1 | Append-only writes; indexes `(target,id,at)`, `(actorId,at)` | Integration: write + query paths |
| T-011 | Frontend API client: fetch wrapper, error-envelope parsing, `requestId` surfacing, `returnTo` handling | M | T-003, T-006 | 2/3/1 | P0 | Every HTTP status in doc 06 §4.6 maps to a typed result | Component tests: one per status code mapping |
| T-012 | Frontend i18n scaffolding: message catalog (namespaced IDs), `Intl` money/time helpers from `amountMinor` | M | T-003 | 2/2/1 | P1 | No user-visible literals in components; `৳` formatting via `Intl.NumberFormat` | Unit: money/time/plural formatting cases |
| T-013 | CI: lint + typecheck + test for both apps | S | T-002, T-003 | 1/3/1 | P0 | PR cannot merge red | CI runs on a deliberately failing fixture once |
| T-014 | Lint rule: enforce module import boundaries (no cross-module internals) — MQ-046 partial | S | T-002 | 1/2/2 | P2 | Importing `modules/x/*` from `modules/y/*` fails lint | Lint unit test with positive/negative fixtures |

### Phase 1 — Identity (milestone M1)

Exit criteria: register/login/logout/`/auth/me` live; permission matrix enforced by middleware; suspended account blocked; 401/403/409/422 paths proven.

| ID | Task | Size | Deps | BV/DE/RK | Pri | Acceptance criteria | Testing requirements |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-015 | Docs: `docs/features/auth.md`, `docs/features/users.md` (WF-001/002, PM-001…008) | S | — | 1/3/1 | P0 | Doc approved before T-016 | Doc review |
| T-016 | `users` module: schema, case-folded unique email, `(role,status)` index, repository, Zod schemas | M | T-005, T-007 | 2/3/1 | P0 | Field set matches doc 05 §3.9; repository typed, no `any` | Integration: unique email, index existence |
| T-017 | `POST /auth/register` (WF-001): validate, uniqueness, `UNVERIFIED` account, session issued | M | T-016 | 3/3/1 | P0 | 201 + session; 409 duplicate email; 422 field errors; no partial account on failure | Route tests: happy/dup/validation; authz n/a (public) |
| T-018 | `POST /auth/login` (WF-002): per-account + per-IP rate limit, generic 401, suspended → 403, audit on limit | M | T-016 | 3/3/1 | P0 | Identical 401 for unknown email vs bad password; 429 with `retryAfter` | Route tests: happy/bad-creds/suspended/rate-limited |
| T-019 | Sessions: Mongo store, httpOnly/Secure/SameSite cookie, TTL index, `GET /auth/me`, logout, logout-all | M | T-018 | 3/3/1 | P0 | Session revocable server-side; `/auth/me` returns role + status | Integration: TTL expiry; revocation after suspend |
| T-020 | `requirePermission(PM-*)` middleware driven by the doc 02 matrix (roles as data) | S | T-007, T-016 | 3/3/1 | P0 | Matrix rows executable as config; every deny → 403 | Matrix test: all PM × role combinations |
| T-021 | CSRF double-submit token on state-changing cookie-authenticated routes | S | T-019 | 2/2/2 | P1 | Missing/mismatched token → 403; GET routes unaffected | Route tests: token present/absent/mismatch |
| T-022 | Frontend: register/login screens, role-aware shell nav, 401 → `/login?returnTo`, 403 page, session via `/auth/me` | L | T-011, T-017…T-021 | 3/3/2 | P0 | Doc 06 §2/§3 routing rules hold; no session data in client bundle | Component tests + axe; returnTo round-trip test |
| T-023 | Password reset — **[MQ-blocked: MQ-005]** | — | — | — | P3 | Backlog; cannot start until ownership flow approved | — |
| T-024 | Email verification — **[MQ-blocked: MQ-004]** | — | — | — | P3 | Backlog | — |
| T-025 | MFA for Support/Admin — **[MQ-blocked: MQ-013]** | — | — | — | P3 | Backlog | — |

### Phase 2 — Catalog & search (milestone M2)

Exit criteria: admin-created station/route/train → published journey with snapshots and fares; guest search returns OD-specific availability with `asOf`; sales-window and validation failures return 422.

| ID | Task | Size | Deps | BV/DE/RK | Pri | Acceptance criteria | Testing requirements |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-026 | Docs: `docs/features/stations.md`, `routes.md`, `trains.md`, `schedules.md`, `search.md` | S | — | 1/3/1 | P0 | Covers BR-001…014, WF-003/008 | Doc review |
| T-027 | `stations` module: unique immutable `code`, IANA timezone, admin CRUD, public list | M | T-007 | 2/2/1 | P1 | Code regex + uniqueness; routes reference by id only (BR-001) | Route tests: happy/dup/validation/403 |
| T-028 | `routes` module: dense `seq`, monotonic offsets, direction, versioning on edit (BR-002…005) | M | T-027 | 2/3/2 | P1 | Invalid seq/offset rejected 422; edit bumps `version`, old journeys keep snapshot | Unit: offset rules; route tests incl. 403 |
| T-029 | `trains` module: coach layout, seat numbering, class enum (default naming per MQ-024), soft delete | M | T-007 | 2/3/2 | P1 | Unique `number`; seat uniqueness per coach; bounds per BR-013 | Unit: layout validation; route tests incl. 403 |
| T-030 | `schedules` (journeys) module: publish with `stops`/`coachLayout` snapshots, unique `(trainId, serviceDate)`, cross-date overlap check (BR-012), trip status, sales window | L | T-028, T-029 | 3/3/3 | P0 | Published journey immutable to later route/train edits; double-scheduling rejected; 422 on invalid times | Integration: snapshot immutability, unique index, overlap matrix; route tests |
| T-031 | Fare table computation at publish: per-OD `fares[]` in minor units (BR-056). **Assumption (A):** base fares entered by admin per class/OD — automatic fare rules **[MQ-blocked: MQ-002]** | M | T-030 | 3/2/2 | P0 | `k*(k-1)/2` bounded rows; integer paisa only; server-computed | Unit: fare matrix, rounding, negative/zero guards |
| T-032 | `seats` availability read: `seatLegs` collection + all five indexes (doc 05 §3.5), OD-specific free-seat query with `asOf` | L | T-005, T-030 | 3/3/3 | P0 | `available(i,j)` = no occupied leg in `i..j-1`; read uses `by_leg` index (no full-journey scan); back-to-back intervals both free | Fixture set: doc 03 §5.2 table + E-01/E-02/E-04/E-17; explain-plan check in T-074 |
| T-033 | `search` module (WF-003): OD + date + filters → journeys with availability snapshot and fare; 422 for unknown station/outside sales window; `asOf` always present | M | T-032, T-031 | 3/3/2 | P0 | Never reports sold-out as available; stale results carry timestamp | Route tests: happy/bad params/window/403-none (public) |
| T-034 | Frontend search input + results (`/`, `/search`): combobox typeahead, swap, date picker, result cards, `asOf` + refresh, skeletons, empty states, filters | L | T-011, T-033 | 3/2/2 | P0 | Doc 06 §6/§7 states all reachable; URL is shareable; a11y combobox + live region | Component tests per state; axe; keyboard pass |

### Phase 3 — Booking core (milestone M3)

Exit criteria: atomic multi-leg allocation under concurrency with zero double-sells; booking `PENDING_PAYMENT` with PNR + hold; lazy + eager expiry; wizard through passenger step.

| ID | Task | Size | Deps | BV/DE/RK | Pri | Acceptance criteria | Testing requirements |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-035 | Docs: `docs/features/bookings.md`, extend `seats.md` (BR-030…045, WF-004) | S | — | 1/3/1 | P0 | Covers allocation protocol (doc 05 §5.3) and state diagram | Doc review |
| T-036 | Allocation service: transactional multi-leg insert, unique `uniq_leg` arbitration, deterministic choice (BR-031), all-or-nothing multi-seat (BR-036) | L | T-032, T-005 | 3/3/3 | P0 | Duplicate key → abort with nothing persisted → `409 SEAT_TAKEN` + fresh candidates; loser retries next free seat | **Concurrency tests** (parallel identical requests); rollback tests; fixture set E-03/E-07/E-14 |
| T-037 | Booking creation: idempotency key, PNR generation, `holdExpiresAt`, server-side fare (BR-056), OD legality (BR-020), fare-change re-confirm trigger (E-20/A7) | L | T-036, T-031 | 3/3/3 | P0 | Same key → same PNR, never two bookings; `passengers.length == seats.length`; money integer | Idempotency replay tests; 409/422 route tests; authz: 401 for guest |
| T-038 | Booking state machine: legal transitions only, conditional `findOneAndUpdate` on current state, audit fields, 409 `INVALID_STATE_TRANSITION` | M | T-037 | 3/3/2 | P0 | Full transition matrix from doc 03 §7 implemented; terminal states immutable (BR-044) | Transition-matrix unit test (legal + every illegal pair) |
| T-039 | Hold expiry: lazy `expiresAt` validation on every allocation read/write + 30s sweeper job releasing to `EXPIRED` (BR-032/033) | M | T-037, T-009 | 3/3/3 | P0 | Seats usable again after expiry; sweeper death does not leak holds (E-18); sweeper skips `AWAITING_GATEWAY` payments | Unit: lazy check; job test: sweep + skip rule; E-18 test |
| T-040 | Booking list/detail endpoints: cursor pagination, own-bookings scope, status projection (BR-045) | M | T-038 | 2/3/1 | P1 | Passenger sees projected vocabulary only; staff scope deferred to T-059 | Route tests: happy/401/403 other-user/422 pagination |
| T-041 | Frontend wizard shell: steps, persisted state, `Idempotency-Key` lifecycle (per submission, rotate after failure), resume unpaid booking (WF-004 A3) | M | T-011, T-019 | 3/3/2 | P0 | Double-click produces one booking; session expiry mid-flow resumes after login | Component tests: key lifecycle, resume, 401 preservation |
| T-042 | Frontend seat selection grid: OD-specific labels, legend, tray, `409 SEAT_TAKEN` dialog with fresh availability, fare re-confirm dialog | L | T-041, T-033 | 3/3/3 | P0 | Grid pattern + roving tabindex + arrows/Enter/Space; occupied seats focusable `aria-disabled`; ≥44px targets | Keyboard-only test; axe; conflict-dialog component test |
| T-043 | Frontend passenger form: one card per seat, field-level 422 mapping (`passengers[n].field`), error summary, fieldset/legend | M | T-042 | 3/2/2 | P1 | Inputs preserved on error; structural passengers==seats enforced | Component tests for each 422 mapping; axe |
| T-044 | Frontend booking history + detail: status badges, state-appropriate primary actions, cancel entry point (dialog itself in Phase 5) | M | T-040 | 2/2/1 | P1 | Status never color-only; load-more pagination with count | Component tests per status row; axe |

### Phase 4 — Payments (milestone M4)

Exit criteria: gateway session created, IPN/validation drives `CONFIRMED` only server-side, duplicate/late/unknown callbacks handled per BR-050…056, ticket rendered.
**External gate: MQ-044 (SSLCommerz sandbox credentials + IPN contract) — adapter develops against the fake gateway until resolved.**

| ID | Task | Size | Deps | BV/DE/RK | Pri | Acceptance criteria | Testing requirements |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-045 | Docs: `docs/features/payments.md` (WF-005, BR-050…056, ADR-0007) | S | — | 1/3/1 | P0 | State machine + verification rules documented | Doc review |
| T-046 | `PaymentGateway` interface + fake gateway for tests (createSession/validate/refund/parseIpn) | S | T-006 | 3/3/1 | P0 | Booking/payment code imports only the interface | Unit tests run entirely on the fake |
| T-047 | SSLCommerz adapter: session creation, validation API call, IPN parsing, refund API. **[MQ-blocked: MQ-044 for live integration]** | M | T-046 | 3/3/3 | P0 | Provider specifics confined to adapter; amount/currency equality enforced (BR-051) | Contract tests against recorded sandbox payloads once MQ-044 lands; fake-backed now |
| T-048 | Initiate payment: `POST /bookings/:id/pay` → payment `INITIATED → AWAITING_GATEWAY`, 302 redirect, ownership + status checks | M | T-047, T-038 | 3/3/2 | P0 | Only `PENDING_PAYMENT` + owner may initiate; amount derived from booking, never client | Route tests: happy/401/403/wrong-state/422 |
| T-049 | IPN endpoint `POST /payments/ipn`: outside session pipeline, signature/verification, idempotent by `gatewayTxnId`, amount match, confirm transaction atomically | L | T-048 | 3/3/3 | P0 | Only validation output confirms; replay → 200 no-op; mismatch → freeze + audit (BR-054) | **Replay/dup tests**; amount-mismatch test; rate-limit test; no-CSRF-exemption abuse |
| T-050 | Late-IPN / expiry freeze: `UNKNOWN` state, legs locked, no auto-confirm/auto-release (BR-052/055) | M | T-049, T-039 | 3/3/3 | P0 | Expiry + successful IPN → frozen, visible to Support; never two confirmed bookings per leg | Unit: predicate-failure paths; E-06/E-10 tests |
| T-051 | Reconciliation job: poll validation API for `AWAITING_GATEWAY`/`UNKNOWN` (default cadence 60s, MQ-011 open) | M | T-050, T-009 | 2/3/2 | P1 | Attempts + `nextAt` persisted; resolves to terminal states | Job tests: reachable/unreachable gateway, backoff |
| T-052 | Frontend payment step: order summary, hold countdown, pay button with idempotency, gateway interstitial with fallback link | M | T-041, T-048 | 3/2/2 | P0 | Countdown announcements at 5min/1min/0 only; no PAN ever in our DOM | Component tests; axe; countdown a11y test |
| T-053 | Frontend `/payments/return`: server-revalidated result states (success/failed/cancelled/expired/unknown/mismatch/502) | M | T-049, T-052 | 3/3/2 | P0 | Never trusts client-reported status; no re-pay button on unknown/expired | Component tests: one per doc 06 §10 result state |
| T-054 | Frontend ticket confirmation screen | M | T-038 | 3/1/1 | P1 | PNR prominent, full text (no image), masked payment reference | Component tests; axe; heading-order test |

### Phase 5 — Cancellation & refunds (milestone M5)

Exit criteria: policy-window cancel releases legs transactionally; refunds enforce limits/idempotency/over-refund guard; full lifecycle to `REFUNDED`/`REFUND_FAILED`.
**External gates: MQ-003 (policy values), MQ-006 (refund limits) — implement behind config with documented defaults (§9).**

| ID | Task | Size | Deps | BV/DE/RK | Pri | Acceptance criteria | Testing requirements |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-055 | Docs: `docs/features/cancellation.md`, `docs/features/refunds.md` (WF-006/007, BR-060…068) | S | — | 1/3/1 | P0 | Policy inputs parameterized, not hardcoded | Doc review |
| T-056 | Cancellation service: authorization, `CONFIRMED`/`CANCEL_REQUESTED` only, not-departed, policy window from config, legs released in same transaction (BR-062), idempotent repeat | M | T-038, T-036 | 3/3/2 | P0 | Departed → 409; outside window → per-policy outcome; repeat → current state | Unit: window/cutoff matrix; transaction rollback test; 403/409 route tests |
| T-057 | Cancel endpoints: `PM-013` self, `PM-015` staff with required reason + audit entry | M | T-056 | 3/3/1 | P0 | Staff cancel always logged with actor+reason; passenger never sees `CANCEL_REQUESTED` | Route tests: owner/staff/stranger/401; audit assertion |
| T-058 | `refunds` module: request creation, Support limit check (MQ-006 default), over-refund guard `sum ≤ captured` (BR-065), idempotency (BR-066) | M | T-049 | 3/3/2 | P0 | Exceeding limit → 403 `REFUND_LIMIT_EXCEEDED`; duplicate → existing record; over-capture rejected pre-gateway | Route tests incl. limit matrix; invariant test at DB+service |
| T-059 | Refund execution: SSLCommerz refund API, `REFUND_PENDING → CONFIRMED/FAILED`, retry job with backoff (BR-064) | M | T-058, T-047, T-009 | 3/3/2 | P0 | Gateway reject → 422, status unchanged, audit; repeated failure → `REFUND_FAILED` visible to staff | Fake-gateway tests: accept/reject/timeout/retry; idempotency |
| T-060 | Frontend cancel dialog + refund status in history/detail: reason field for staff, projected statuses, `CANCEL_WINDOW_CLOSED` copy | M | T-057, T-044 | 2/2/1 | P1 | Focus moves to updated status after cancel; inputs/confirm patterns per doc 06 §12 | Component tests; axe; announcement test |

### Phase 6 — Operations (milestone M6)

Exit criteria: Support completes WF-009; Admin completes WF-008/010 with audit; passenger dashboard live; all three role journeys from doc 02 §6 demonstrated.

| ID | Task | Size | Deps | BV/DE/RK | Pri | Acceptance criteria | Testing requirements |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-061 | Docs: `docs/features/admin-ops.md`, `docs/features/account.md` | S | — | 1/3/1 | P0 | Covers WF-008/009/010, PM-040…043 | Doc review |
| T-062 | Booking oversight endpoints: lookup by PNR/email/phone, masked payment view (no PAN ever), generic 404, identity gate hook (A8/MQ-012 open) | M | T-040 | 2/3/2 | P1 | No existence hints on miss; support sees masked only | Route tests: 403 for passenger, masked assertion, generic-404 test |
| T-063 | Refund queue + approval endpoints: list, approve (PM-017), partial amount+reason | S | T-058 | 2/2/1 | P1 | Approval audited; over-capture rejected | Route tests: approve/deny/limit/403 |
| T-064 | User & role admin endpoints: list, create staff account, assign role, suspend with reason + session revoke, last-admin self-demotion block (A9/MQ-014) | M | T-020, T-016 | 2/3/2 | P1 | Suspend revokes sessions immediately; last admin → 409 | Route tests: 403 non-admin, 404 missing user, 409 last-admin, audit assertions |
| T-065 | Audit query endpoints: filters (target/actor/date), cursor pagination | S | T-010 | 1/2/1 | P2 | Append-only source; admin-only | Route tests: 403 for all non-admin, filter correctness |
| T-066 | Dashboard endpoints: trips today, payment exceptions, refund queue age, expiring holds (role-filtered: Support = first four, no admin data) | M | T-051, T-059, T-039 | 2/3/2 | P1 | Support payload contains no user/config admin data | Route tests: role payload diff, empty-state data |
| T-067 | Frontend admin shell + dashboard widgets with skeletons and widget-level 503 retry | M | T-066, T-011 | 2/2/1 | P1 | No blank dashboard on failure; 403 renders 403 state not 404 | Component tests; axe |
| T-068 | Frontend trains/schedules screens: coach-layout editor, stop editor (dense seq/monotonic), publish, trip cancel, impact-report dialog, `VERSION_CONFLICT` reload | L | T-029, T-030 | 2/3/2 | P1 | Capacity below sold count blocked; concurrent edit never silently overwrites | Component tests: conflict + impact dialogs; 422 mapping; axe |
| T-069 | Frontend oversight/refund screens: PNR lookup, masked detail, assist cancel/refund with reason, refund queue with limit error copy | M | T-062, T-063, T-057 | 2/2/1 | P1 | `REFUND_LIMIT_EXCEEDED` inline escalation message | Component tests incl. limit error; axe |
| T-070 | Frontend users + audit screens: filters, load-more, suspend confirm, role badge | M | T-064, T-065 | 2/2/1 | P2 | Last-admin 409 explained in UI | Component tests; axe |
| T-071 | Frontend passenger dashboard `/account`: needs-action card with hold countdown, upcoming journey card, recent activity, profile link | M | T-040, T-052 | 3/2/1 | P1 | Pay-now resumes payment step; countdown announced at milestones only | Component tests; axe; countdown a11y |

### Phase 7 — Hardening & release (milestone M7)

Exit criteria: all jobs in place, security pass, a11y pass, index/perf verification, E2E smoke green, MVP release candidate.

| ID | Task | Size | Deps | BV/DE/RK | Pri | Acceptance criteria | Testing requirements |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-072 | Docs: `docs/features/release-checklist.md` | S | — | 1/3/1 | P1 | Exit gates enumerated per phase | Doc review |
| T-073 | Trip-departure finalizer job (journey → DEPARTED/COMPLETED; blocks late cancels) | S | T-030, T-009 | 2/2/1 | P1 | Departed trips reject cancellation with support path | Job test with fake clock |
| T-074 | Data lifecycle jobs: seatLegs archive on completion, retention TTLs per doc 05 §7 | M | T-009 | 1/2/2 | P2 | Retention matches table; master data untouched | Integration: archive + TTL behavior |
| T-075 | Security pass: helmet, CORS allow-list, rate limits on auth/search/webhook, log-PII audit, masked payment data check (PM-032) | M | T-007 | 2/3/2 | P0 | No PAN/PII anywhere in responses or logs | Route tests for limits; log-scan assertion |
| T-076 | Accessibility verification pass: keyboard-only walkthrough, axe on every screen, screen-reader spot checks (results, seat grid, payment return) | M | all FE tasks | 2/2/3 | P1 | WCAG 2.1 AA per doc 06 §14; zero critical axe violations | Automated axe suite + documented manual checklist |
| T-077 | Performance/index verification: explain plans for availability reads and search; budgets recorded (MQ-040 open) | M | T-032, T-033 | 2/2/2 | P2 | No full-collection scans on hot paths; budgets documented pending SRS | Explain-plan assertions in integration tests |
| T-078 | E2E smoke suite: guest search → register → book → pay (fake gateway) → ticket → cancel → refund; role 403 gates | M | all | 3/3/2 | P0 | Suite green in CI on every PR | Full path above + negative gates per role |
| T-079 | Notification dispatch stub: hook points on state changes, no-op implementation — **[MQ-blocked: MQ-001/007]** | S | T-009 | 1/2/1 | P3 | Call sites exist; behavior documented as blocked | Unit: stub invoked, no side effects |

### Backlog (P3 — not in MVP, listed so scope stays honest)

Password reset (MQ-005) · email verification (MQ-004) · MFA (MQ-013) · bulk trip cancellation/refund (MQ-019) · connecting routes (MQ-015) · waitlist (MQ-031) · rebook/date change (MQ-030) · per-passenger/segment cancellation (MQ-029) · alternate refund methods (MQ-017) · ticket PDF/QR · notification center (MQ-001/007) · external IdP/OAuth (MQ-042) · shared contract package (MQ-043) · metrics stack (MQ-045) · OpenAPI generation (MQ-047).

## 7. Dependency graph (critical path)

```mermaid
flowchart TD
  subgraph P0[Phase 0 Foundation]
    T002[T-002/003 bootstrap] --> T005[T-005 db]
    T006[T-006 errors] --> T007[T-007 pipeline]
    T007 --> T009[T-009 jobs]
  end
  subgraph P1[Phase 1 Identity]
    T007 --> T016[T-016 users] --> T017[T-017 register] --> T018[T-018 login] --> T019[T-019 sessions] --> T020[T-020 permissions]
    T019 --> T022[T-022 auth UI]
  end
  subgraph P2[Phase 2 Catalog & Search]
    T020 --> T028[T-028 routes] --> T030[T-030 journeys] --> T031[T-031 fares]
    T030 --> T032[T-032 availability] --> T033[T-033 search] --> T034[T-034 search UI]
  end
  subgraph P3[Phase 3 Booking]
    T032 --> T036[T-036 allocation] --> T037[T-037 booking create] --> T038[T-038 state machine]
    T037 --> T039[T-039 hold expiry]
    T038 --> T041[T-041 wizard] --> T042[T-042 seat grid] --> T043[T-043 passengers]
  end
  subgraph P4[Phase 4 Payments]
    T038 --> T048[T-048 initiate] --> T049[T-049 IPN] --> T050[T-050 freeze] --> T051[T-051 reconciliation]
    T048 --> T052[T-052 payment UI] --> T053[T-053 return page] --> T054[T-054 ticket]
  end
  subgraph P5[Phase 5 Cancel & Refund]
    T038 --> T056[T-056 cancel svc] --> T057[T-057 cancel API]
    T049 --> T058[T-058 refunds] --> T059[T-059 refund exec]
  end
  subgraph P6[Phase 6 Operations]
    T040 --> T062[T-062 oversight]
    T058 --> T063[T-063 refund queue]
    T020 --> T064[T-064 user admin]
    T066[T-066 dashboards] --> T067[T-067 admin UI]
    T062 --> T069[T-069 ops UI]
  end
  subgraph P7[Phase 7 Hardening]
    T049 --> T075[T-075 security]
    T032 --> T077[T-077 perf]
    T054 --> T078[T-078 E2E]
  end
```

Critical path (longest dependency chain): **T-002 → T-005 → T-007 → T-016 → T-019 → T-020 → T-028 → T-030 → T-032 → T-036 → T-037 → T-048 → T-049 → T-054 → T-078.**
Any slip on this chain slips the milestone; items not on it (T-065, T-070, T-074) can absorb schedule pressure.

## 8. Risk register

| # | Risk | RK | Phase | Mitigation (task) |
| --- | --- | --- | --- | --- |
| R1 | Double-sell of seats under concurrency | 3 | 3 | Unique leg index as sole authority + transactional allocation, proven by concurrency tests (T-036, ADR-0003) |
| R2 | SSLCommerz contract/credentials unknown (MQ-044) | 3 | 4 | Fake gateway first (T-046); adapter isolated (T-047); live integration is a gated sub-task, not a blocker for state-machine tests |
| R3 | Late IPN vs hold expiry interplay (BR-052) | 3 | 4 | Freeze-not-decide rule + reconciliation job (T-050/T-051); sweeper skip rule (T-039) |
| R4 | Seat grid accessibility complexity | 3 | 3 | Grid pattern with keyboard tests and axe from day one (T-042), verification pass (T-076) |
| R5 | Open policy MQs (003/006/008/016) block cancel/refund copy and values | 2 | 5 | Config seams with documented defaults (§9); UI copy driven by API-provided bounds (doc 06 §15) |
| R6 | Dev environment without replica set (SC-004) | 2 | 0 | Boot-time check fails fast (T-005); local single-node RS documented in foundation doc |
| R7 | Contract drift between apps (MQ-043 shared package unapproved) | 2 | all | Zod schemas authored per module, imported by FE for UX only; drift caught by route + component tests |
| R8 | No SRS/NFR targets (MQ-040) | 2 | 7 | Record measured budgets in T-077 pending SRS |
| R9 | Single-instance job runner | 1 | 0/4 | DB lease in T-009; upgrade path preserved (ADR-0009) |
| R10 | Scope creep from backlog items | 2 | all | Backlog section is exhaustive; no task exists without a §6 row (AGENTS 12) |

## 9. Open requirements blocking or shaping tasks

| MQ | Blocks | Default while open (assumption) |
| --- | --- | --- |
| MQ-002 fare rules | T-031 automatic fares | Admin-entered base fare per class/OD at publish (A) |
| MQ-003 cancellation policy | T-056 window/cutoff/tiers | Config values, documented placeholders; UI reads bounds from API |
| MQ-004 / MQ-005 verification & reset | T-023, T-024 | Not built; accounts usable immediately |
| MQ-006 refund limits | T-058 | Config ceiling for Support; Admin unlimited |
| MQ-008 hold TTL | T-039 | 10 minutes (A) |
| MQ-011 reconciliation cadence | T-051 | 60s + after callbacks |
| MQ-012 identity verification | T-062 | Hook only; disclosure gated off until approved |
| MQ-013 MFA | T-025 | Not built; staff login = password only (flagged risk) |
| MQ-014 suspension authority / last admin | T-064 | Suspend immediate, last-admin block on (A9) |
| MQ-016 sales window | T-030/T-033 | Window from journey `salesWindow` field; generic 422 copy |
| MQ-044 SSLCommerz contract | T-047 live | Fake/recorded payloads; integration gated |
| MQ-046 boundary lint | T-014 | Rule ships in Phase 0 |

## 10. Out of scope for this roadmap

Everything in the §6 backlog; any new top-level directory/app (AGENTS 2); any dependency not already justified by an ADR (AGENTS 7); features without an approved `docs/features/` entry (AGENTS 1/12).

## 11. Traceability

| Phase | Workflows (doc 02) | Rules (doc 03) | ADRs | UX (doc 06) |
| --- | --- | --- | --- | --- |
| 0 | — | — | 0001, 0002, 0003, 0006, 0008, 0009 | §4.6, §15 |
| 1 | WF-001, WF-002 | BR-040 (logging) | 0004, 0005, 0006 | §2, §3, §4.5, §4.6 |
| 2 | WF-003, WF-008 | BR-001…014, BR-022, BR-056 | 0003, 0004 | §6, §7 |
| 3 | WF-004 | BR-020…045, E-01…E-20 | 0003, 0006 | §8, §9, §12, §4.9 |
| 4 | WF-005 | BR-050…056, E-06/E-08/E-09/E-10 | 0007, 0008 | §10, §11 |
| 5 | WF-006, WF-007 | BR-060…068 | 0007 | §12 |
| 6 | WF-008, WF-009, WF-010 | BR-040, BR-045 | 0006, 0008 | §13 |
| 7 | all | all | all | §14, §16 |
