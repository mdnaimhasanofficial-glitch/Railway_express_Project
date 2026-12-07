# ADR-0002: Modular monolith organized by feature modules

- **Status:** Accepted
- **Date:** 2026-12-01
- **Related:** `docs/04-system-architecture.md` §3.1, `docs/README.md`, AGENTS rules 4, 7; SC-003

## Context

Charter specifies a Modular Monolith. Domain rules (docs/03) span booking, allocation, payment, and refund state machines; teams of this size need clear ownership and per-feature testability without microservice overhead.

## Decision

`src/modules/<feature>/` where each module contains:

```
<feature>.routes.ts     # HTTP wiring only (thin)
<feature>.schema.ts     # Zod request/response schemas
<feature>.service.ts    # business logic + domain rules (BR-*)
<feature>.policy.ts     # authorization/eligibility rules (PM-*, BR-060)
<feature>.repository.ts # MongoDB access
<feature>.types.ts      # module-local types
index.ts                # public interface only
ui/                     # web UI slice (components, hooks) — imports contracts, never services/repos
```

Rules:

1. Cross-module calls go through the target module's `index.ts` only — no reaching into internals.
2. Controllers never contain business logic (parse → authorize → call service → respond).
3. Shared code is limited to true cross-cutting concerns: `config`, `db`, `errors`, `logger`, `jobs`, `gateways`.
4. New top-level directories/apps require approval (AGENTS 2).

Planned modules: `auth`, `users`, `trains`, `schedules`, `search`, `bookings`, `payments`, `cancellation`, `admin/ops`.

## Alternatives considered

1. **Layered folders** (all controllers, all services, all repos together) — simplest start, but feature changes scatter across folders and logic leaks into controllers; rejected.
2. **Microservices per domain** — independent scale; rejected: distributed transactions for seat+payment would contradict BR-030/050 atomicity requirements and add infra against AGENTS 7.

## Consequences

+ Ownership and tests map 1:1 to features. + Single deployable, one DB.
− No compile-time module isolation in TS → enforcement by convention + lint rule (import restriction) — lint rule work is pending (MQ-046).
− Shared DB means schema coupling across modules; mitigated by module-owned collections and the public-interface rule.
