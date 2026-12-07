# ADR-0003: MongoDB access — Mongoose, typed models, DB-level uniqueness

- **Status:** Accepted — amended 2026-12-05 (native driver → Mongoose)
- **Date:** 2026-12-01
- **Related:** `docs/04-system-architecture.md` §3.4, `docs/03-domain-rules.md` BR-030/031/036, SC-004

## Context

Seat non-overlap (BR-023) and multi-leg atomic allocation (BR-036) require exact control over unique indexes and transactions. AGENTS rules 3/7 demand strict types and no unnecessary dependencies.

## Decision

1. Use **Mongoose** (amended 2026-12-05) with **typed models** per module; the connection is created once in `src/database` and shared.
2. **Validation lives at the HTTP boundary (Zod)** — no second validation layer inside the data layer, no implicit casting.
3. **The unique index `(journeyId, coachCode, seatNo, seq)` is the authority for no-double-sell** (BR-030). Application-level availability checks are UX optimizations only; duplicate-key errors are mapped to `Conflict` at the repository.
4. **Replica set is a deployment requirement** (SC-004) so multi-document transactions can cover: multi-leg insert + booking creation, and status change + leg release (BR-042).
5. Dev fallback if transactions are unavailable: compensate by deleting inserted legs (safe because each leg insert is independently constrained).
6. Compound indexes declared next to repositories; queries from doc 03 §5.3 (`journeyId, seq, coachCode, seatNo`).
7. Boot-time Zod validation of environment config (`src/lib/config`).

## Alternatives considered

1. **Official `mongodb` driver** — exact control, no implicit casting; superseded by Mongoose (amended 2026-12-05) for schema DX and less hand-written mapping.
2. **Prisma/Others on Mongo** — nicer DX; rejected: extra dependency, Mongo-specific feature gaps.
3. **Optimistic availability check only (no unique index)** — fewer moving parts; rejected: concurrent requests could double-sell, violating BR-030.

## Consequences

+ Exact control over concurrency behavior; single validation layer; no `any`.
− Schemas maintained by hand → versioned documents + backfill scripts (migration tooling undecided, MQ-041).
− Replica set required locally and in prod (SC-004); without it, allocation must fall back to the compensation path.
