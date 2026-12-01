# ADR-0009: DB-backed in-process job runner with an upgrade path to a queue

- **Status:** Accepted
- **Date:** 2026-12-01
- **Related:** `docs/04-system-architecture.md` §3.9, BR-033/052/055/064, MQ-011

## Context

Seat-hold expiry (BR-033), payment reconciliation (BR-055/052), refund retries (BR-064), and departure finalization require background execution. AGENTS 7 forbids adding infrastructure (Redis) that the MVP cannot justify.

## Decision

1. **MVP: an in-process runner + a persistent work collection** in MongoDB: jobs are rows (`type`, `runAt`, `attempts`, `payload`, `leaseUntil`).
   - Leasing via conditional update prevents double execution if a second instance is ever added.
   - Sweeper interval 30s for hold expiry; 60s for payment reconciliation; retries use exponential backoff.
2. **Lazy checks remain authoritative:** allocation/status code always evaluates `expiresAt` (BR-033) — a dead runner must never leak seats (E-18).
3. A thin `JobQueue` seam (`enqueue`, `register handler`) hides storage details so the runner can be swapped for BullMQ/Redis without touching callers.
4. Required jobs (docs/04 §3.9 table): hold expiry, payment reconciliation, refund retry, session TTL (native), notification dispatch (stub until MQ-001/007), trip finalizer.
5. One `jobs` module in `shared/` (cross-cutting), but handlers live in their owning feature module.

## Alternatives considered

1. **BullMQ + Redis** — robust retries/visibility, horizontal workers; rejected *for now*: new infra + ops cost unjustified at MVP scale; the seam keeps it a drop-in later.
2. **Plain `setInterval`** — simplest; rejected: jobs lost on restart, no retries/visibility, no per-item state.
3. **External cron invoking scripts** — no new code; rejected: split business logic, no domain context, harder to test.

## Consequences

+ No extra infrastructure; jobs survive restarts; testable with fake clocks/queues; single lease already prevents double-run.
− Single-instance throughput ceiling and polling latency (fine for TTL/reconciliation granularity).
− Upgrade to an external queue requires re-implementing the seam's storage — anticipated, not speculative.
