# 04 — System Architecture

Role: senior architect review. Sources: `docs/README.md`, `docs/02-user-roles-and-flows.md`, `docs/03-domain-rules.md`, `AGENTS.md`.
SRS (`docs/01-srs.md`) still missing — quality attributes are taken from NFR intent, not a formal NFR set; flagged as MQ-040.
Each major decision has an ADR in [`docs/adr/`](adr/); this document explains context, alternatives, and trade-offs.

## 1. Context and drivers

| Driver | Source | Architectural consequence |
| --- | --- | --- |
| Modular monolith | `docs/README.md` | Module isolation, no cross-module internals |
| Two apps, one repo | Charter decision | Explicit frontend/backend boundary over REST |
| No double-sell of seats | BR-030/023 | DB-level uniqueness, transactional allocation |
| Server-side validation & authz | AGENTS rule 5 | Validation/auth middleware at every route |
| Strict TypeScript, minimal deps | AGENTS 3/7 | Thin libraries, schema-first validation |
| SSLCommerz payments | Decision | Provider abstraction, webhook idempotency |
| Segment-based inventory | doc 03 §5 | Leg-scoped queries, job-driven expiry |
| Documentation-first, tests per feature | AGENTS 1/6 | Architecture must keep seams testable |

## 2. Architecture overview

```mermaid
flowchart TB
  subgraph Client
    B[Browser]
  end
  subgraph Frontend["Web — src/app — Next.js (App Router, TS, Tailwind, shadcn/ui)"]
    RSC[Server Components / Pages]
    SA[Server Actions / API client]
    UI[Client Components]
    LG[lib: session, api client, zod schemas for UX]
  end
  subgraph Backend["API — src/server — Express + TS (modular monolith)"]
    MW[middleware: session → authz → validate → rate-limit]
    subgraph Modules[modules/* — feature modules]
      AUTH[auth]
      USR[users]
      TRN[trains]
      SCH[schedules]
      SRCH[search]
      BK[bookings]
      PAY[payments]
      CXL[cancellation/refund]
      ADM[admin/support ops]
    end
    SH[shared: config, db, errors, logger, jobs, gateways]
    MV[thin route handlers per module]
  end
  DB[(MongoDB<br/>replica set)]
  GW[SSLCommerz]
  J[Job runner: hold expiry, reconciliation, notifications]

  B --> UI
  B --> RSC
  RSC --> SA
  UI --> SA
  SA -->|"REST /api/v1 (cookie session)"| MW
  MW --> MV --> Modules
  Modules --> DB
  PAY --> GW
  J --> DB
  J -.-> GW
  SA -.-> LG
```

## 3. Evaluation of alternatives (with trade-offs)

### 3.1 Modular monolith structure

| Option | Pros | Cons | Verdict |
| --- |---|---|---|
| **A. Layered app (controllers/services/repos as global folders)** | Simple to start | Feature changes touch many folders; no module boundary; easy to leak logic into controllers | Rejected |
| **B. Modular monolith (modules own routes/logic/data)** chosen | Clear ownership, matches AGENTS 4, testable per feature, deployable as one unit | Requires enforced import rules; some duplication of wiring | **Selected** |
| **C. Microservices (booking, payment, search)** | Independent scale | Ops cost, distributed transactions for seat+payment, unjustified for MVP | Rejected (over-engineering) |

**Structure decided:** each module = `routes → service → repository`, plus `*.schema.ts` (Zod), `*.types.ts`, `*.policy.ts` where authz/eligibility rules live (BR-060, PM limits). Modules expose a public `index.ts`; importing another module's internal files is a violation.

**Trade-off accepted:** one deployable, shared DB — scaling is vertical for search-heavy paths; mitigated by indexing (doc 03 §5.3) rather than splitting services.

### 3.2 Frontend/backend boundaries

| Option | Pros | Cons |
|---|---|---|
| **A. Next.js full-stack (Route Handlers as the API)** | One app, no CORS, simpler deploys | Repo decision chose two apps; couples UI deploys to API; Next.js edge/server runtime constraints on long work |
| **B. Next.js UI + separate Express API (chosen)** | Clear security boundary: API enforces validation/authz independent of UI; independent scaling/deploys; UI never sees DB | Two deploys, CORS/cookie config, duplicated types (mitigated by shared schema package or codegen) |
| **C. Next.js UI + tRPC** | End-to-end types | Extra paradigm + deps; REST is sufficient and language-agnostic for SSLCommerz callbacks |

**Boundary rules:** Frontend never touches MongoDB or business rules. Next.js server components/server actions call the API as a client. Sessions travel in an `httpOnly` cookie scoped to the API; Next.js derives UI session state via `/api/v1/auth/me`. Shared *contracts* only (Zod request/response schemas) may be imported by both sides — never shared repositories/services.

**Trade-off accepted:** CORS and cookie-domain configuration (dev: proxy via Next.js rewrites to avoid CORS; prod: same-site domain or explicit `SameSite` + CORS allow-list).

### 3.3 Route Handler (API) architecture

| Option | Pros | Cons |
|---|---|---|
| **A. REST resources, versioned (`/api/v1/...`)** chosen | Matches HTTP semantics, easy for webhooks (SSLCommerz IPN), cacheable, well understood | Contract duplication on client |
| **B. RPC-style actions (`POST /cancelBooking`)** | Simple mapping | Breaks HTTP semantics, harder caching/idempotency |
| **C. GraphQL** | Flexible queries | Invalidation/caching complexity, extra dependency, overkill for fixed flows |

**Pipeline chosen (uniform for every route):**

```
request → requestID → rateLimit → session/authz → schema validate → controller
        → service (domain logic, BR rules) → repository → response | AppError → error middleware
```

- Controllers stay thin (AGENTS 4): parse → authorize → call service → shape response.
- Input validated once at the boundary (Zod); services receive typed, already-validated input.
- Idempotency-Key honored on `POST /bookings` and payment-initiating routes (BR-035).
- Webhook route (`POST /payments/ipn`) is outside the session pipeline: signature/amount verification instead (BR-050/051), exempt from CSRF but rate-limited and idempotent (BR-053).

**Trade-off accepted:** versioning in path (`v1`) costs a re-mount later; cheaper than header versioning complexity at this stage.

### 3.4 MongoDB access strategy

| Option | Pros | Cons |
|---|---|---|
| **A. Mongoose** | ODM, hooks, built-in casting | Double validation (Mongoose + Zod), weaker type inference, implicit casting hides input bugs, heavier |
| **B. Native driver + typed repositories + Zod** chosen | Full control, exact TS types, no implicit casting, one validation layer, raw ops needed for leg uniqueness/transactions | Schemas maintained manually (acceptable: boundary is Zod) |
| **C. Prisma/ODM over Mongo** | Nice DX | Mongo support gaps, extra dep against AGENTS 7 |

**Decisions:**
1. One connection pool, injected via `src/database`; repositories receive the DB handle (testable with in-memory fakes).
2. **Uniqueness in the data layer:** unique index `(journeyId, coachCode, seatNo, seq)` is the authority for BR-030 — application checks are optimizations only.
3. **Transactions:** required for multi-leg all-or-nothing allocation (BR-036) and status+release atomicity (BR-042). Requires a **replica set** — a system constraint (`SC-004`). Local dev fallback: single-node replica set; if unavailable, a compensation saga (delete inserted legs on failure) — acceptable because leg insert is unique-indexed either way.
4. Field-level sanitization at repository boundary; no `any` — repository signatures carry domain types from `*.types.ts`.

**Trade-off accepted:** no ORM migrations; schema evolution handled with versioned documents + backfill scripts (MQ-041: migration tooling).

### 3.5 Authentication approach

| Option | Pros | Cons |
|---|---|---|
| **A. Stateless JWT in localStorage** | No server store | XSS token theft, no server-side revocation (suspend PM-008 impossible), refresh complexity |
| **B. Server-side session in httpOnly cookie (chosen)** | Revocable (suspend/logout), CSRF-protected cookie, small tokens, server authority | Session lookup per request (cheap: indexed Mongo collection); logout-all needs store |
| **C. NextAuth/Auth.js in Next.js** | Fast to build | Wrong layer: the API must authorize without the UI (AGENTS 5) |
| **D. OAuth/SSO providers** | Defer → MQ-042 | |

**Decisions:** password hashing with `argon2id` (or `bcrypt` if argon2 unavailable → note dependency justification, AGENTS 7); session id in `httpOnly`, `Secure`, `SameSite=Lax` cookie; sessions persisted in Mongo with `expiresAt` TTL index; per-route authorization table (doc 02 matrix) implemented as explicit `requirePermission(PM-xxx)` middleware — roles are data, not code branches; CSRF: double-submit token for state-changing cookie-authenticated routes; rate limiting on auth routes (WF-002 F3).

**Trade-off accepted:** cookie scope/domain coupling across the two apps (see 3.2).

### 3.6 Validation strategy

| Option | Pros | Cons |
|---|---|---|
| **A. Zod schemas at HTTP boundary** chosen | Single source of truth, TS type inference (`z.infer`), reusable in client for UX parity | Manual wiring per route |
| **B. class-validator + decorators** | Familiar in Nest | Reflection, heavier, decorator style |
| **C. express-validator only** | Lightweight | Types not inferred, easy to validate without typed result |
| **D. DB-level only (Mongoose casting)** | Zero code | Violates AGENTS 5, errors arrive too late |

**Decisions:** one Zod schema per request/response per module (`*.schema.ts`); `422` with field-level error envelope (matches doc 02 F-paths); server re-validates everything (client validation is UX only — BR/AGENTS 5); business-rule checks (overlap, policy windows) live in services as domain validation, distinct from input validation.

**Trade-off accepted:** contract schemas duplicated between apps unless a shared package is introduced — approval needed for a new package (AGENTS 2) → MQ-043.

### 3.7 Payment provider abstraction

| Option | Pros | Cons |
|---|---|---|
| **A. SSLCommerz calls inline in booking flow** | Fewest files | Untestable without network, provider logic leaks into booking, swap = rewrite |
| **B. `PaymentGateway` interface + `SslCommerz` adapter (chosen)** | Booking/payment state machines stay provider-agnostic; tests use a fake gateway; future provider = one adapter | One indirection (justified by state machines BR-050…055 and testability) |

**Interface (conceptual, no code):** `createSession(booking) → session/redirect`, `validate(callback) → VerifiedPayment | Invalid`, `refund(payment, amount) → RefundAck`, `parseIpn(raw) → GatewayEvent`.

**Rules encoded:** only `validate()` output may transition `AWAITING_GATEWAY → VERIFIED_SUCCESS` (BR-050); amount/currency equality (BR-051); idempotency keyed on `gatewayTxnId` (BR-053); refunds go through the same adapter with retry/backoff (BR-064). Callback payload parsing, signature rules, and sandbox base URL are SSLCommerz-specific and confined to the adapter → API-doc details are MQ-044 (need sandbox credentials).

**Trade-off accepted:** interface shaped to SSLCommerz's session+IPN model; a provider with a different model may need interface revision (accepted, revisit only if a second provider appears — AGENTS 7).

### 3.8 Error handling

| Option | Pros | Cons |
|---|---|---|
| **A. Central `AppError` taxonomy + one error middleware (chosen)** | Uniform client contract, no stack leaks, maps domain failures (seat conflict → 409) | Discipline required to stop ad-hoc `res.status(500)` |
| **B. Per-handler try/catch everywhere** | Explicit | Inconsistent responses, duplicated mapping |
| **C. Global result objects (Rust-style)** | Pure | Un-idiomatic TS, ceremony |

**Decisions:** error kinds: `ValidationError(422)`, `AuthError(401)`, `Forbidden(403)`, `NotFound(404)`, `Conflict(409 — seat conflict, idempotency, state transition)`, `RateLimited(429)`, `UpstreamError(502/503 — gateway, DB)`, `Internal(500)`. Response envelope: `{ error: { code, message, fields?, requestId } }` — `code` is stable and machine-readable (`SEAT_TAKEN`, `HOLD_EXPIRED`); `message` is display-safe. Success envelope consistent (data or data+pagination). Logs carry `requestId`, user id, module; 5xx logged with stack, never returned. Async route wrappers guarantee errors reach the middleware.

**Trade-off accepted:** mapping DB duplicate-key errors to `Conflict` must happen at repository level (leaky but explicit).

### 3.9 Background jobs

| Option | Pros | Cons |
|---|---|---|
| **A. External queue (BullMQ + Redis)** chosen for scale | Retries, visibility, horizontal workers | New infra (Redis) violates AGENTS 7 at this stage |
| **B. In-process scheduled runner + DB-backed work table (chosen for MVP)** | No new infra; jobs survive restart via Mongo state; testable | Single instance, no distributed lock beyond DB |
| **C. `setInterval` only** | Trivial | Lost on restart, no retries, no visibility |
| **D. cron outside app** | Simple ops | No domain context, split logic |

**MVP decision: B**, with the work items persisted so A/D can be adopted without changing callers (a thin `JobQueue` seam — justified, not speculative: jobs are required by BR-033/052).

**Required jobs:**

| Job | Trigger | Rule |
|---|---|---|
| Hold expiry sweeper | every 30s | BR-033/032 |
| Payment reconciliation | every 60s + after callbacks | BR-055/052, MQ-011 |
| Refund retry with backoff | on `REFUND_FAILED` | BR-064 |
| Session cleanup | TTL index | auth |
| Notification dispatch | on state change | MQ-001/007 — stub only until decided |
| Trip-departure finalizer | schedule-based | BR-060/067 |

**Trade-off accepted:** single-instance runner; guard with DB lease (`leaseUntil`) so adding a second instance is safe later.

## 4. Request lifecycle (happy path booking)

```mermaid
sequenceDiagram
  participant UI as Frontend
  participant MW as Middleware
  participant C as Controller (thin)
  participant S as Booking service
  participant R as Leg repository
  participant P as PaymentGateway
  UI->>MW: POST /api/v1/bookings (cookie + Idempotency-Key)
  MW->>MW: rate limit → session → requirePermission(PM-011) → zod validate
  MW->>C: typed input
  C->>S: createBooking(input, actor)
  S->>S: fare calc (BR-056), OD legality (BR-020)
  S->>R: insert legs in txn (unique index = BR-030)
  alt seats free
    R-->>S: legs inserted
    S-->>C: booking PENDING_PAYMENT + hold expiry
    C-->>UI: 201 {pnr, expiresAt}
  else duplicate leg
    S-->>C: AppError Conflict(SEAT_TAKEN)
    C-->>UI: 409 + fresh availability
  end
```

## 5. Cross-cutting requirements

- **Security:** helmet/security headers, CORS allow-list, rate limits (auth, search, webhooks), no PII in logs, masked payment data (PM-032), audit log collection for privileged actions (PM-041, BR-040).
- **Consistency:** all state transitions through service layer with conditional updates (`findOneAndUpdate` with expected state) to avoid lost updates (BR-040).
- **Testing (AGENTS 6):** services testable with fake repositories and fake gateway; route-level tests cover validation/authz failures; overlap logic tested exhaustively (doc 03 §5.2 table is the fixture set).
- **Observability:** request id, structured logs, error counts; metrics deferred → MQ-045.
- **Config:** `src/lib/config` reads env once, validates with Zod at boot; fail fast on missing vars.

## 6. ADR index

| ADR | Title | Status |
|---|---|---|
| [ADR-0001](adr/ADR-0001-two-apps-one-repo.md) | Two apps in one repo: Next.js UI + Express API | Accepted |
| [ADR-0002](adr/ADR-0002-modular-monolith-modules.md) | Modular monolith with feature modules | Accepted |
| [ADR-0003](adr/ADR-0003-mongodb-access.md) | Native Mongo driver + repositories + Zod; leg unique index as truth | Accepted |
| [ADR-0004](adr/ADR-0004-validation-zod-boundary.md) | Zod validation at HTTP boundary | Accepted |
| [ADR-0005](adr/ADR-0005-authentication.md) | Server-side sessions in httpOnly cookie | Accepted |
| [ADR-0006](adr/ADR-0006-rest-api.md) | Versioned REST with uniform middleware pipeline | Accepted |
| [ADR-0007](adr/ADR-0007-payment-gateway-abstraction.md) | PaymentGateway interface with SSLCommerz adapter | Accepted |
| [ADR-0008](adr/ADR-0008-error-handling.md) | AppError taxonomy + central error middleware | Accepted |
| [ADR-0009](adr/ADR-0009-background-jobs.md) | DB-backed in-process job runner (upgrade path to queue) | Accepted |

## 7. Constraints & open items

Constraints (`SC`): **SC-001** stack per charter (Next.js/TS/Tailwind/shadcn/MongoDB). **SC-002** two-app layout. **SC-003** modular monolith, single backend deployable. **SC-004** MongoDB must run as replica set (transactions, BR-036). **SC-005** AGENTS.md rules binding (deps justified, structure fixed).

Open: **MQ-040** SRS/NFR targets (latency, concurrency) missing. **MQ-041** migration tooling. **MQ-042** external IdP/OAuth in scope? **MQ-043** shared contract package approval. **MQ-044** SSLCommerz sandbox credentials + exact IPN/validation API contract. **MQ-045** metrics/monitoring stack. **MQ-046** lint rule for module import boundaries + inline-status ban. **MQ-047** OpenAPI contract generation. Carried: MQ-001, 007, 008, 010, 011, 003, 002.
