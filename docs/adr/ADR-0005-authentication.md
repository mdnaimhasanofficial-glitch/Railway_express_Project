# ADR-0005: Server-side sessions in an httpOnly cookie

- **Status:** Accepted
- **Date:** 2026-12-01
- **Related:** `docs/04-system-architecture.md` §3.5, `docs/02-user-roles-and-flows.md` WF-002, PM-006/007/008

## Context

Roles are Passenger, Support, Administrator. Account suspension (PM-008), forced logout, and role changes must take effect immediately. AGENTS 5 requires authorization enforced server-side on every route.

## Decision

1. **Opaque session id** in an `httpOnly; Secure; SameSite=Lax` cookie; session records stored in MongoDB with a TTL `expiresAt` index.
2. Auth middleware resolves the session → user → roles; route-level `requirePermission(PM-xxx)` implements the doc 02 matrix explicitly (data-driven roles, not scattered `if (role === …)` checks).
3. Passwords hashed with **argon2id** (fallback `bcrypt` only if argon2 is unavailable — dependency justified then).
4. CSRF protection: double-submit token on all cookie-authenticated state-changing requests; IPN webhook exempt (authenticated by payload validation, BR-050/051).
5. Rate limits on login/register (WF-002 F3) and password reset (MQ-005).
6. `POST /auth/me` is the single UI source of session state; no session data in the frontend bundle.

## Alternatives considered

1. **Stateless JWT in localStorage** — no session store; rejected: XSS token theft, no server-side revocation (suspend/logout-all impossible), refresh-token complexity.
2. **JWT in httpOnly cookie** — revocable only with a blocklist ≈ a session store anyway; rejected as a strictly worse session table.
3. **NextAuth/Auth.js in the UI layer** — fast; rejected: the API must authorize itself (AGENTS 5); UI is not the security boundary.
4. **OAuth/external IdP** — out of scope pending MQ-042.

## Consequences

+ Immediate revocation, small attack surface, server is the single authority.
− One session lookup per request (indexed read — acceptable; if it ever matters, cache with short TTL).
− Cookie domain must be coordinated across the two apps (ADR-0001).
