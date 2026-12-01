# ADR-0004: Zod validation at the HTTP boundary

- **Status:** Accepted
- **Date:** 2026-12-01
- **Related:** `docs/04-system-architecture.md` §3.6, AGENTS rule 5

## Context

Every request must be validated server-side before touching business logic (AGENTS 5), with strict TypeScript (AGENTS 3) and minimal dependencies (AGENTS 7).

## Decision

1. One **Zod schema per request/response** in each module's `*.schema.ts`; types derived via `z.infer` (never hand-written duplicates).
2. Middleware validates params/query/body before the controller; failures → `422` with a field-level error envelope `{ error: { code: 'VALIDATION', fields } }` (matches WF failure paths in docs/02).
3. **Domain rules are not Zod schemas**: overlap (BR-023), policy windows (BR-060), and fare recalculation (BR-056) are service-layer domain validation producing `Conflict`/`BusinessRule` errors.
4. Client-side validation mirrors schemas for UX only and is never trusted.
5. Response schemas used on high-risk routes (payments, booking confirmations) to prevent field leakage.

## Alternatives considered

1. **class-validator + decorators** — familiar; rejected: reflection, heavier, style conflicts with plain TS modules.
2. **express-validator** — light; rejected: no type inference, easy to validate without typed results.
3. **Mongoose/DB validation only** — rejected: violates boundary-validation rule; errors surface too late with unclear messages.

## Consequences

+ One source of truth for shape and types; predictable 422 contract; testable.
− Contract schemas duplicated between Frontend and Backend until a shared package is approved (MQ-043).
− Zod is a dependency — justified by AGENTS 7 (boundary validation cannot be done reasonably otherwise).
