# ADR-0001: Two apps in one repository

- **Status:** Accepted (amended 2026-12-02)
- **Date:** 2026-12-01
- **Related:** `docs/04-system-architecture.md` §3.2, SC-002
- **Amendment (2026-12-02):** packaging only — the two apps now live in one npm package (root `package.json`, halves under `src/`). Two processes, independent deploys, and the security boundary are unchanged.

## Context

Charter defines separate web and API halves in one repo (explicit decision over a single Next.js full-stack app). The API must enforce validation and authorization independently of the UI (AGENTS rule 5), and SSLCommerz IPN/webhooks need an always-on HTTP surface independent of UI deploys.

## Decision

Two deployable apps in one repository (one npm package since the amendment; each half runs as its own process):

- Web — `src/app` (+ `components/`, `hooks/`, `lib/`) — Next.js (App Router), UI only. No DB access, no business rules.
- API — `src/server` (+ `src/database/`, `src/modules/`) — Express + TypeScript, the modular monolith; sole owner of data, validation, authorization, payments.

Communication: REST `/api/v1` over an `httpOnly` session cookie. Contracts (Zod request/response schemas) are the only shared artifacts; shared repositories/services are forbidden.

Dev ergonomics: Next.js rewrites proxy `/api/*` to the backend (no CORS in dev); production uses an explicit CORS allow-list + `SameSite=Lax` cookie.

## Alternatives considered

1. **Single Next.js app with Route Handlers** — one deploy, no CORS; rejected: couples UI and API lifecycle, weaker separation of the security boundary, webhook/worker concerns inside a request-scoped runtime.
2. **tRPC frontend↔backend** — end-to-end types; rejected: extra paradigm/dependency, REST already language-agnostic for gateway callbacks (AGENTS 7).

## Consequences

+ API security model testable and enforceable without UI. + Independent scaling/deploys.
− Two deployments, CORS/cookie domain config, potential contract drift → mitigated by shared schemas (needs approval for a shared package, MQ-043).
− Cross-app type duplication risk — must be managed by process until a shared package is approved.
