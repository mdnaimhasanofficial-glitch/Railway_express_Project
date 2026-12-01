# ADR-0006: Versioned REST API with a uniform middleware pipeline

- **Status:** Accepted
- **Date:** 2026-12-01
- **Related:** `docs/04-system-architecture.md` §3.3, AGENTS 4/5

## Context

The API serves the Next.js UI, a payment gateway webhook, and future clients. Flows in docs/02 define explicit HTTP outcomes (401/403/409/422/429).

## Decision

1. **REST resources under `/api/v1`**; routes declared inside each module (`<feature>.routes.ts`) and mounted centrally.
2. **Fixed pipeline per route:** `requestId → rateLimit → session/authn → requirePermission(PM-*) → zod validation → controller → service → repository`.
3. Controllers thin (AGENTS 4): parse → authorize → call service → shape response.
4. **Idempotency-Key** required on booking creation and payment initiation (BR-035); duplicate key returns the original resource.
5. Separate **unauthenticated pipeline** for webhooks: `parse → verify (gateway) → idempotent apply`, rate-limited, CSRF-exempt.
6. Errors always flow to the central error middleware (ADR-0008) — no ad-hoc responses.
7. Documented contract lives in `docs/` (OpenAPI deferred, MQ-047).

## Alternatives considered

1. **RPC-style action endpoints** — trivial mapping; rejected: breaks HTTP semantics, complicates caching/idempotency.
2. **GraphQL** — flexible; rejected: extra dependency, caching/invalidation complexity, no consumer needs flexibility yet (AGENTS 7).
3. **tRPC** — typed end-to-end; rejected with ADR-0001 (REST is gateway-agnostic and framework-neutral).

## Consequences

+ One predictable behavior for every route; security and validation cannot be "forgotten" per handler.
− Versioned path will eventually need v2 re-mount — accepted.
− REST contract duplication on the client until shared schemas are approved (MQ-043).
