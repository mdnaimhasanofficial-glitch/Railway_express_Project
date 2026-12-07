# 07 — Security Threat Model

Sources: `docs/02-user-roles-and-flows.md` (roles, PM matrix, failure paths), `docs/03-domain-rules.md` (BR-*), `docs/04-system-architecture.md` §3.5/§3.8/§5, `docs/05-database-design.md` (retention, indexes), ADR-0004…0008, AGENTS rules 3/5/6.
Scope: the Express API, its MongoDB data, the session cookie boundary, and the SSLCommerz integration. Frontend-only concerns (XSS in components) are covered only where they cross the API boundary.
Method: threat categories below are analyzed with STRIDE, mapped to the **OWASP API Security Top 10 (2023)**, and assigned controls marked as **[Existing]** (approved in docs/ADRs), **[Proposed]** (needs approval), or **[MQ-xxx]** (open requirement).
No application code is specified here; controls are behavioral requirements for later feature docs.

## 1. Assets, trust boundaries

| Asset | Why it matters | Integrity/Confidentiality |
| --- | --- | --- |
| Accounts & sessions | Full account takeover → money movement via bookings | Integrity + Confidentiality |
| Seat inventory (`seatLegs`) | Double-sell destroys the core invariant (BR-030) | Integrity |
| Bookings / PNR | Travel entitlement + passenger PII (name, NID) | Integrity + Confidentiality |
| Payments / refunds | Direct financial loss | Integrity |
| Fare & schedule master data | Price/capacity tampering | Integrity |
| Gateway & DB credentials | Lateral movement, gateway impersonation | Confidentiality |
| Audit logs | Forensic trust; tampering hides attacks | Integrity |

Trust boundaries: **B1** browser → API (cookie + CSRF) · **B2** Next.js server actions → API · **B3** API → MongoDB · **B4** API → SSLCommerz (outbound) · **B5** SSLCommerz IPN → `POST /payments/ipn` (untrusted inbound) · **B6** job runner → same DB (holds, reconciliation).

## 2. STRIDE ↔ threat categories ↔ OWASP API risks

| Requested category | STRIDE | OWASP API Security 2023 |
| --- | --- | --- |
| Authentication attacks | Spoofing | API2:2023 Broken Authentication |
| Authorization failures | Elevation of privilege | API5:2023 Broken Function Level Authorization |
| Unauthorized booking access | Elevation / Info disclosure | API1:2023 Broken Object Level Authorization |
| Seat-booking manipulation | Tampering | API6:2023 Unrestricted Access to Sensitive Business Flows, API1 |
| Payment fraud | Tampering / Repudiation | API6, API10:2023 Unsafe Consumption of APIs |
| Webhook forgery & replay | Spoofing / Repudiation | API10, API8:2023 Security Misconfiguration |
| API abuse | Denial of service | API4:2023 Unrestricted Resource Consumption |
| Data exposure | Information disclosure | API3:2023 Broken Object Property Level Authorization, API8 |
| Rate limiting | Denial of service | API4 |
| Secret management | Elevation / Info disclosure | API8 |

Full OWASP API Top 10 coverage: API1 (T-07…T-10), API2 (T-01), API3 (T-06), API4 (T-05, T-08), API5 (T-02), API6 (T-03, T-04), API7 (T-04 webhook SSRF), API8 (T-06, T-09), API9 (T-10), API10 (T-04, T-05).

## 3. Threat catalog

### T-01 Authentication attacks — API2

| # | Threat | Existing controls | Gaps / additional controls |
| --- | --- | --- | --- |
| T-01.1 | Credential stuffing / brute force on `/auth/login` | Per-account + per-IP rate limits, `429` + audit (WF-002 F3); identical `401` for unknown email vs bad password (WF-002 F1); argon2id hashing (ADR-0005 §3) | **[Proposed]** backoff/lockout thresholds live in `src/lib/config`, not code; **[MQ-013]** MFA for Support/Admin |
| T-01.2 | Session hijacking (cookie theft) | Opaque id in `httpOnly; Secure; SameSite=Lax` cookie, server-side session store with TTL + immediate revocation (ADR-0005 §1, PM-008) | **[Proposed]** TLS-only in prod (HSTS); rotate session id on login (fixation) — not yet specified |
| T-01.3 | Session/token guessing | Session `token` unique-indexed, server-generated; PNR is not an auth factor anywhere | **[Proposed]** specify entropy floor for session tokens and PNR in the auth feature doc |
| T-01.4 | Password-reset token abuse (replay, enumeration) | Rate limit on reset (ADR-0005 §5); non-enumerating response pattern used by login | **[MQ-005]** ownership flow; token single-use + short TTL + non-enumerating `202` required by the feature doc |
| T-01.5 | Login before email verification | — | **[MQ-004]** verification requirement (A3 unapproved); until decided, `UNVERIFIED` status exists (docs/05 §3.9) and must block nothing silently — feature doc must decide |
| T-01.6 | Session fixation / CSRF on cookie-authenticated writes | Double-submit `X-CSRF-Token` on all state-changing cookie requests; IPN exempt but payload-verified (ADR-0005 §4) | **[Existing]** — enforce via the fixed pipeline (ADR-0006 §2), tested per feature |

### T-02 Authorization failures — API5

| # | Threat | Existing controls | Gaps / additional controls |
| --- | --- | --- | --- |
| T-02.1 | Route shipped without `requirePermission` | Fixed pipeline mandates `requirePermission(PM-*)` per route; routes are thin (ADR-0006 §2, AGENTS 4) | **[Proposed]** review/lint rule asserting every route declares a PM (pairs with MQ-046 import-boundary lint) |
| T-02.2 | Mass assignment: client sets `role`/`status` on profile update | One Zod schema per request; unknown keys rejected/stripped at boundary (ADR-0004 §1) | **[Proposed]** explicit allow-list per mutation in the feature doc (`role` only via `PATCH /users/{userId}/role`, PM-007) |
| T-02.3 | Support attempts admin-only action (refund over limit, role assign) | Matrix implemented explicitly as `requirePermission` (docs/02 §3); over-limit → `403 REFUND_LIMIT_EXCEEDED` (ADR-0008); denied action audited (WF-009 F2) | **[MQ-006]** refund ceiling value; **[MQ-014]** suspend authority |
| T-02.4 | Passenger reaches staff functions (and vice versa) | Role data, not code branches (ADR-0005 §2); booking create is Passenger-only per matrix (PM-011 ✘ for staff) | **[Existing]** — covered by role-matrix tests (§6) |

### T-03 Unauthorized booking access — API1

| # | Threat | Existing controls | Gaps / additional controls |
| --- | --- | --- | --- |
| T-03.1 | Horizontal BOLA: user A opens user B's booking by id | Ownership scope `bookings.userId` on every self-service read/write; staff path is separate (`/support/*`, PM-014) with audit | **[Existing]** — the ownership predicate must live in the service query, never only in the controller (AGENTS 5); required negative tests (§6) |
| T-03.2 | PNR enumeration to fetch tickets | PNR unique but server-generated; generic `404` with no existence hints (WF-009 F1); PNR never accepted as sole credential | **[Proposed]** PNR lookup for support only via authenticated lookup (PM-006) + identity check **[MQ-012]** |
| T-03.3 | List endpoint leaks other users' bookings | "my bookings" driven by `(userId, createdAt)` index; cursor pages scoped by userId | **[Existing]** |
| T-03.4 | Payment/refund object reads cross-account | Payment is 1:1 with booking (unique `bookingId`); reads gated by ownership or PM-031/032 | **[Existing]** |
| T-03.5 | Staff detail view over-discloses (other passengers' NID, payment data) | PM-032 masking (no PAN/expiry ever rendered); BR-045 status projection | **[MQ-012]** identity-verification procedure before disclosure; **[MQ-048]** PII retention/anonymization |

### T-04 Seat-booking manipulation — API6, API1

| # | Threat | Existing controls | Gaps / additional controls |
| --- | --- | --- | --- |
| T-04.1 | Overlapping-segment double sell (concurrent last-seat race) | Discrete leg rows + unique `(journeyId, coachCode, seatNo, legSeq)`; transaction aborts loser → `409 SEAT_TAKEN` (BR-030, docs/05 §5) — DB is the authority, app checks are optimizations only | **[Existing]** |
| T-04.2 | Client tampers with fare/amount at booking time | Amount computed server-side from the journey fare table (BR-056); any client `expectedFareAmountMinor` is a confirm-hint compared against the server value, never used as the charge | **[Existing]** |
| T-04.3 | Hold squatting: book-and-never-pay to block inventory | Short hold TTL (BR-032, **[MQ-008]** value); lazy expiry re-checked on every allocation use (BR-033) so a dead sweeper cannot leak seats | **[MQ-057]** cap concurrent `PENDING_PAYMENT` holds per account (scalping/bot abuse, API6) |
| T-04.4 | Resurrect an expired hold via late payment | Confirm predicate re-filters `status + holdExpiresAt > now` at write time; late IPN freezes instead of confirming (BR-052, docs/05 §6.3) | **[Existing]** |
| T-04.5 | Direct status manipulation (mark own booking `CONFIRMED`) | No client-writable status field; every transition is a conditional server-side update (BR-040, docs/04 §5) | **[Existing]** |
| T-04.6 | Availability probing to map inventory | Public search/availability is an approved product behavior (A1, PM-010) with `asOf` snapshots | Rate-limit search (§T-08); no per-seat identity disclosure beyond free-seat lists already required by the UX |

### T-05 Payment fraud — API6, API10

| # | Threat | Existing controls | Gaps / additional controls |
| --- | --- | --- | --- |
| T-05.1 | Fake "payment succeeded" via client redirect | Booking → `CONFIRMED` only via server-side validation API, never client-reported status (BR-050, WF-005 S1) | **[Existing]** |
| T-05.2 | Amount tampering / partial payment | `gatewayTxnId` must match session, amount + currency equal booking `amountMinor` (BR-051); mismatch → `AMOUNT_MISMATCH` freeze, never confirm (BR-054) | **[Existing]** |
| T-05.3 | Currency downgrade / rounding tricks | Currency equality inside BR-051; all money integer minor units (docs/03 §1.4) | **[MQ-020]** currency confirmation |
| T-05.4 | Paying a different booking than the one initiated | Payment bound to `bookingId` (unique, 1:1); `tran_id`/session derived server-side from the payment record | **[Existing]** |
| T-05.5 | Replaying a valid old callback onto a new payment | Idempotency by `gatewayTxnId` + "not previously consumed" check (BR-051/053); stored once, first wins | **[Existing]** |
| T-05.6 | Refund fraud by insider (Support) | Refund ceilings per role (**[MQ-006]**), `sum(refunds) ≤ captured` enforced in code and pre-update check (BR-065), actor+reason recorded (BR-063), admin approval PM-017, duplicate requests return the existing record (BR-066) | **[Existing]** except MQ values; all refund attempts audited (PM-041) |
| T-05.7 | Negative / zero / over-refund amounts | `amountMinor` int64 ≥ 0 at boundary; over-refund rejected before the gateway call (WF-007 F4) | **[Existing]** |
| T-05.8 | Trusting gateway error/success body directly | Only `PaymentGateway.validate()` output may advance state (ADR-0007 §4); failures leave booking `PENDING_PAYMENT` with retry (WF-005 F1/F2) | **[MQ-044]** exact gateway contract/sandbox |

### T-06 Webhook forgery and replay — API10, API8

| # | Threat | Existing controls | Gaps / additional controls |
| --- | --- | --- | --- |
| T-06.1 | Forged IPN claiming success | Unauthenticated pipeline is `parse → verify → idempotent apply` (ADR-0006 §5); authenticity from server-side validation API + amount match, not the payload's `status` (BR-050/051) | **[MQ-044]** exact field/signature rules; optional source-IP allowlist as defense-in-depth |
| T-06.2 | Replayed/double IPN | Unique `gatewayTxnId`; first accepted, replays return `200` with no state change (BR-053); callback digests stored for audit without replaying payloads (docs/05 §3.7) | **[Existing]** |
| T-06.3 | Late IPN after hold expiry used to force confirmation | Confirm predicate fails → freeze `UNKNOWN`, never auto-confirm, never silent release; legs locked pending Support (BR-052/055) | **[MQ-010]** late-IPN resolution policy |
| T-06.4 | Callback-triggered SSRF (payload-supplied URLs) | Validation/gateway base URLs come from `src/lib/config` (boot-validated), never from callback fields; parsing confined to the adapter (ADR-0007 §2) | **[Existing]** — feature doc must keep URL fields out of `parseIpn` output |
| T-06.5 | Oversized/hostile payload to the webhook | Body-size cap at Express boundary; webhook rate-limited; errors via central middleware (doc 04 §3.3/§5) | **[Existing]** |
| T-06.6 | Verification outage used to force false negatives | `503` + reconciliation job (BR-055, doc 04 §3.9) so lost callbacks are recovered server-side | **[MQ-011]** reconciliation cadence |

### T-07 API abuse — API4, API6

| # | Threat | Existing controls | Gaps / additional controls |
| --- | --- | --- | --- |
| T-07.1 | Credential/PII scraping, enumeration | Generic `404`, cursor pagination caps (`limit ≤ 100`), auth routes rate-limited (ADR-0005 §5) | **[Existing]** |
| T-07.2 | Search/availability cost attack (expensive queries) | Search is read-only, indexed by `(routeId, serviceDate)` / `by_leg` (docs/05); rate limits on search named in doc 04 §3.3/§5 | **[MQ-016]** sales-window bounds to keep date ranges finite |
| T-07.3 | Idempotency-key registry abuse | Keys bound to `requestHash` (mismatch → `409`), 24 h TTL (docs/05 §3.9) | **[Proposed]** per-account key creation quota |
| T-07.4 | Automated bulk booking (bots) | Authored via hold TTL + expiry (T-04.3) | **[MQ-057]** hold quota; anomaly entries in audit for repeated `SEAT_TAKEN`/expiry patterns |
| T-07.5 | Huge request bodies / deep pagination | Body-size cap; `limit` bounded; money/arrays bounded by Zod schemas (ADR-0004) | **[Existing]** |

### T-08 Data exposure — API3, API8

| # | Threat | Existing controls | Gaps / additional controls |
| --- | --- | --- | --- |
| T-08.1 | Over-broad responses (BOPLA): extra fields leak | Response schemas on high-risk routes (payments, booking confirmations) prevent field leakage (ADR-0004 §5); repositories map to domain types, never raw docs (doc 04 §3.4) | **[Proposed]** extend response validation to all routes over time |
| T-08.2 | Card data / PAN exposure | PANs never stored; `callbacks[]` keeps digests only (PM-032, docs/05 §3.7); support view masked | **[Existing]** |
| T-08.3 | PII (NID, names) in logs | No PII logged; `requestId` + actor id only; stacks never returned (ADR-0008 §4) | **[MQ-048]** retention/anonymization period |
| T-08.4 | Error leakage (stack traces, internals) | Single error middleware; display-safe messages; repo maps duplicate-key → `Conflict` without leaking internals (ADR-0008) | **[Existing]** |
| T-08.5 | NoSQL/operator injection via query params | Zod validates shape/enums before use; filters built from typed fields only — client objects are never spread into Mongo filters | **[Proposed]** explicit rule in every feature doc's validation section |
| T-08.6 | CORS/cookie misconfiguration widening origin access | CORS allow-list, dev proxy, coordinated cookie domain (doc 04 §3.2/§5, ADR-0001) | **[Existing]** — prod cookie `Domain` must be verified at deploy (**[MQ-054]** edge config review) |
| T-08.7 | Database exposure | Replica set (SC-004), field-level sanitization at repository boundary | **[Proposed]** deployment controls: Mongo on private network, auth enabled, least-privilege user, TLS in transit — must be stated in the deployment doc |

### T-09 Rate limiting — API4

| # | Threat | Existing controls | Gaps / additional controls |
| --- | --- | --- | --- |
| T-09.1 | Brute force / replay storms | `429` with `Retry-After` + `error.retryAfter` taxonomy (ADR-0008); audit entry on limit exceed (WF-002 F3) | **[Existing]** |
| T-09.2 | One-size limit fails distinct costs | Tiers named for auth, search, webhook (doc 04 §3.3/§5) | **[Proposed]** tier table (strict on auth, medium on search/availability, normal on writes, strict on webhook) with thresholds in `src/lib/config` |
| T-09.3 | Distributed bypass / edge attacks | MVP is single-instance (doc 04 §3.9) so in-process limits suffice | **[MQ-054]** edge/WAF rate limiting and DDoS posture |

### T-10 Secret management — API8, API9

| # | Threat | Existing controls | Gaps / additional controls |
| --- | --- | --- | --- |
| T-10.1 | Secrets in repo or client bundle | `src/lib/config` reads env once, Zod-validates at boot, fails fast (doc 04 §5); no session data in the frontend bundle (ADR-0005 §6); gateway specifics confined to the adapter (ADR-0007 §2) | **[Existing]** — secret values must never appear in `info`/error payloads |
| T-10.2 | Gateway store credentials leaked via logs | PII-free logging rule (ADR-0008 §4) | **[Proposed]** explicit redaction list (gateway `store_passwd`, DB URI, session tokens) in the logger contract |
| T-10.3 | No rotation story for gateway/DB credentials | — | **[MQ-053]** secret storage (env vs manager) + rotation cadence for SSLCommerz and DB credentials |
| T-10.4 | Sandbox/production credential mix-up | Sandbox vs production config isolated inside the SSLCommerz adapter (ADR-0007 §2) | **[MQ-044]** sandbox credentials; boot must reject mixed env config |
| T-10.5 | Version sprawl exposing stale, unpatched API surface | Single version mounted (`/api/v1`), contract-first via this document + `docs/api/openapi.yaml` (MQ-047) | **[Existing]** — any future `v2` requires retiring `v1` deliberately (API9) |

## 4. Defense-in-depth summary

| Layer | Control | Ref |
| --- | --- | --- |
| Boundary | Fixed pipeline: requestId → rateLimit → session → `requirePermission` → Zod → controller | ADR-0006 §2 |
| Boundary | Dual factor on writes: session cookie + CSRF double-submit | ADR-0005 §4 |
| Data | DB-arbitrated seat uniqueness + transactions | BR-030, SC-004 |
| Data | Conditional updates on every state transition (no lost updates) | BR-040, docs/05 §5.3 |
| Money | Server-computed amounts, integer minor units, equality re-check at gateway | BR-051/056 |
| Gateway | Adapter isolation; `validate()` is the only path to `CONFIRMED`; idempotent callbacks | ADR-0007, BR-050/053 |
| Session | Server-side opaque sessions, TTL, instant revocation, logout-all | ADR-0005 §1 |
| Errors | Central taxonomy, no stacks, no PII, stable codes | ADR-0008 |
| Audit | Append-only logs for privileged actions with actor + reason | PM-041, BR-040 |
| Jobs | Hold expiry (lazy + sweeper), reconciliation, refund retry | BR-033/055/064 |

## 5. Proposed controls requiring approval

1. Session-id rotation on login; entropy floors for session tokens and PNR.
2. Per-account concurrent `PENDING_PAYMENT` hold cap → **MQ-057**.
3. Per-account `Idempotency-Key` creation quota.
4. Rate-limit tier table with thresholds in config (no numbers hardcoded in code or docs).
5. Deployment doc: Mongo private-network/auth/TLS requirements; HSTS; verified cookie `Domain`.
6. Lint rule: every route declares `requirePermission` (extends MQ-046).
7. Response-schema validation extended beyond high-risk routes.
8. Logger redaction list (gateway secrets, DB URI, tokens).

## 6. Security test requirements (AGENTS 6)

Every feature doc's test plan must include, beyond happy/validation paths:

1. **Authorization matrix tests** mirroring docs/02 §3: for each route, one allowed role and at least one denied role → `403` + audit entry.
2. **BOLA tests**: user A accessing user B's booking/payment/refund id → `403`/`404`, never `200`.
3. **CSRF tests**: state-changing cookie request without `X-CSRF-Token` → rejected.
4. **Mass-assignment test**: `role`/`status` in a profile update → rejected/stripped; role changes only via PM-007 route.
5. **Idempotency tests**: same key + same body → original resource (`Idempotency-Replayed`); same key + different body → `409 DUPLICATE_IDEMPOTENCY_KEY`.
6. **Webhook tests** with `FakeGateway` (ADR-0007 §3): forged success payload → not confirmed; replayed IPN → one state change; amount mismatch → freeze; late IPN → freeze not confirm.
7. **Rate-limit tests**: exceeded login/search → `429` with `Retry-After`.
8. **Leak assertions**: error responses contain no stack/PII; logs contain no password, NID, PAN, or gateway secrets.

## 7. Residual risk & open requirements

Carried: **MQ-004** email verification · **MQ-005** reset ownership · **MQ-006** refund ceilings · **MQ-010** late IPN policy · **MQ-011** reconciliation cadence · **MQ-012** identity verification for disclosure · **MQ-013** MFA · **MQ-014** suspension authority · **MQ-016** sales window · **MQ-020** currency · **MQ-045** monitoring/alerting thresholds · **MQ-048/049** PII and audit retention · **MQ-044** gateway contract.

New: **MQ-053** secret storage & rotation · **MQ-054** edge rate limiting / WAF + cookie-domain review · **MQ-055** dependency & container vulnerability scanning cadence · **MQ-056** penetration-test / security-review scope · **MQ-057** per-account concurrent seat-hold cap.

Out of scope for this document: physical/social attacks, network-layer DDoS beyond edge limits (MQ-054), supply-chain scanning process (MQ-055), and frontend component XSS beyond the API boundary.
