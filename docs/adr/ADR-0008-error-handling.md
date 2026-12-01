# ADR-0008: AppError taxonomy with central error middleware

- **Status:** Accepted
- **Date:** 2026-12-01
- **Related:** `docs/04-system-architecture.md` §3.8, WF failure paths in `docs/02-user-roles-and-flows.md`

## Context

Docs/02 defines specific failure outcomes (401/403/404/409/422/429/503) for each workflow; AGENTS requires consistent, predictable behavior and no leaked internals.

## Decision

1. A single `AppError` base with a fixed taxonomy mapped to HTTP status:

| Class | Status | Example codes |
|---|---|---|
| `ValidationError` | 422 | `VALIDATION` with `fields[]` |
| `AuthError` | 401 | `UNAUTHENTICATED`, `SESSION_EXPIRED` |
| `Forbidden` | 403 | `FORBIDDEN`, `REFUND_LIMIT_EXCEEDED` |
| `NotFound` | 404 | `BOOKING_NOT_FOUND` |
| `Conflict` | 409 | `SEAT_TAKEN`, `HOLD_EXPIRED`, `INVALID_STATE_TRANSITION`, `DUPLICATE_IDEMPOTENCY_KEY` |
| `RateLimited` | 429 | `RATE_LIMITED` with `retryAfter` |
| `UpstreamError` | 502/503 | `GATEWAY_UNAVAILABLE`, `DB_UNAVAILABLE` |
| `Internal` | 500 | unexpected |

2. Response contract: `{ error: { code, message, fields?, requestId } }` — `code` stable and machine-readable; `message` display-safe; success responses use a consistent envelope (`data` + pagination where applicable).
3. One error middleware at the end of the pipeline; async wrappers guarantee rejections reach it.
4. Logging: `requestId`, actor id, module, and stack for 5xx — stacks never returned to clients; PII never logged.
5. Repository layer maps Mongo duplicate-key → `Conflict`, transient errors → `UpstreamError`.

## Alternatives considered

1. **try/catch in every handler** — explicit; rejected: inconsistent responses and duplicated mapping drift over time.
2. **Result objects (`ok/err`) everywhere** — pure; rejected: un-idiomatic for this codebase, high ceremony.
3. **Let exceptions bubble with default Express handler** — rejected: leaks stack/shape, violates documented failure paths.

## Consequences

+ Uniform client contract; client can branch on stable `code`s; central place for audit entries.
− Requires discipline to forbid inline `res.status(...)` — enforceable by review/lint (MQ-046).
