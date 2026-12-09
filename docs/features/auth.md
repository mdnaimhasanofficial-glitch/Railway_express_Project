# Feature: Auth (`auth`) — steps 1–2: signup, sign-in

Status: step 1 (signup) approved via the auth instruction (2026-12-08). Step 2 (sign-in) implemented 2026-12-08, awaiting review. Session and role-admin steps land only when their own instruction arrives (§9).

## 1. Goal

Authentication powered by **better-auth**, owned by the API half, MongoDB storage. Every signup gets role `passenger` by default; `operator` and `admin` are granted later from an admin dashboard. Step 1 delivered `POST /api/auth/sign-up/email` + `/signup`; step 2 adds `POST /api/auth/sign-in/email` + the `/login` page (WF-002), end to end.

## 2. Decisions (relative to existing docs)

| # | Decision | Basis / deviation |
| --- | --- | --- |
| D1 | better-auth runs on the **Express API** (`api/`), never in the web half | ADR-0001/0005: the API authorizes itself; rejected "auth in the UI layer" |
| D2 | better-auth's DB-backed session in an `httpOnly; SameSite=Lax` cookie implements ADR-0005's session model (TTL cleanup via the adapter's `session` index) | session store + revocation semantics unchanged |
| D3 | **Roles: `passenger` \| `operator` \| `admin`** | user decision 2026-12-08; renames doc 02's "Support" → "operator" (doc 02 sync pending, see §9) |
| D4 | Role is server-owned: `user.additionalFields.role` with `input: false`, `defaultValue: "passenger"` | never trust client input (AGENTS 5); clients cannot set a role at signup |
| D5 | Hashing: better-auth's built-in algorithm instead of argon2id (ADR-0005 §3) | dependency-driven; no argon2 native build |
| D6 | CSRF: better-auth's Origin check + `SameSite=Lax` instead of a double-submit token (ADR-0005 §4) | equivalent protection for cookie-auth POSTs; flag if you want the token anyway |
| D7 | Duplicate email: better-auth returns **422 `USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL`** (WF-001 F1 says 409) | better-auth's handler owns the wire contract; the UI maps it to the inline "already registered" error — no account created either way |
| D8 | Email verification off for now (WF-001 S2 / MQ-004) | lands as its own step with an email service |
| D9 | User gains server-owned `status: ACTIVE \| SUSPENDED \| UNVERIFIED` (`input: false`, default `UNVERIFIED` — doc 05's schema). Sign-in blocks **only** `SUSPENDED` → 403 `ACCOUNT_SUSPENDED`, checked at session creation i.e. **after** password verification, so status can't be used to probe accounts. `UNVERIFIED` is not blocked yet (that is WF-002 A1, deferred with D8). Users created before step 2 have no field → treated as not-suspended; no migration | WF-002 F2 needs the 403 now; the admin dashboard that flips `SUSPENDED` lands in step 4 — tests set the field directly in the DB (user decision 2026-12-08) |
| D10 | Rate limits: **per-account** ours — 5 failed sign-ins / 15 min per email (env `SIGN_IN_MAX_FAILED_ATTEMPTS`, `SIGN_IN_FAILURE_WINDOW_SECONDS`, read at request time) → `429 RATE_LIMITED` + `Retry-After` + `retryAfter`; in-memory single-process store; one `console.warn` audit line when the limit is reached (WF-002 F3), not on every blocked request. **Per-IP** stays better-auth's built-in (3 req / 10 s on `/sign-in`, production by default) — dev/test deliberately run without it: every dev request is `127.0.0.1`, so one shared bucket would only break local testing and the test suite. Built-in 429 shape is `{ message }` + `X-Retry-After`; ours adds `retryAfter` + `Retry-After` — the UI reads either | WF-002 F1/F3, T-01.1 (thresholds from config, not code), T-018 (user decision 2026-12-08). In-memory resets on restart; swap for a shared store if the API ever runs multi-instance |

## 3. Wiring

- **Instance** — `api/src/modules/auth/auth.ts`: `betterAuth({ database: mongodbAdapter(...) })` over the **mongoose connection** (`mongoose.connection.db` + `getClient()` so the adapter gets transactions → WF-001 F3 "no partial account"; requires the replica set, SC-004/ADR-0003). `emailAndPassword.enabled: true`.
- **Route** — `api/src/modules/auth/auth.routes.ts`: `toNodeHandler` mounted at `/api/auth/{*splat}` (Express 5 wildcard), **before** `express.json()` (better-auth reads the raw body itself). Wired in `app.ts` assembly only.
- **Sign-in hooks** — `api/src/modules/auth/sign-in-rate-limit.ts`: per-account failure counter wired as better-auth `hooks.before` / `hooks.after` on `/sign-in/email` (D10); `databaseHooks.session.create.before` in `auth.ts` blocks suspended accounts at session creation (D9, WF-002 F2).
- **Dev proxy** — `web/next.config.ts` rewrites `/api/*` → `http://localhost:4000/api/*` (ADR-0001 dev ergonomics; browser stays same-origin so the session cookie is first-party).
- **Env** — `api/.env.example` (placeholders; real values go in `api/.env`):

  | Var | Placeholder | Notes |
  | --- | --- | --- |
  | `PORT` | `4000` | API port the proxy targets |
  | `MONGODB_URI` | `mongodb://127.0.0.1:27017/railway_express?replicaSet=rs0&serverSelectionTimeoutMS=5000` | replica set required (SC-004) |
  | `BETTER_AUTH_SECRET` | `change-me-32+chars-secret-placeholder!!` | ≥ 32 chars; replace before any shared env |
  | `BETTER_AUTH_URL` | `http://localhost:3000` | browser origin seen through the proxy — better-auth's Origin check compares against it |
  | `SIGN_IN_MAX_FAILED_ATTEMPTS` | `5` | per-email lockout threshold (D10, T-01.1) |
  | `SIGN_IN_FAILURE_WINDOW_SECONDS` | `900` | rolling window for the per-email counter (D10) |

- **Boot order** — `server.ts` now runs `connectDatabase()` **before** `app.listen` (fail fast without a replica set, and the auth instance's Mongo handle exists on the first request).

## 4. Signup contract (WF-001)

`POST /api/auth/sign-up/email` body `{ name, email, password }`:

| Case | Response | UI behavior |
| --- | --- | --- |
| Valid, new email | `200` `{ token, user }` + session cookie; `user.role = "passenger"` | redirect to `/` (search entry) |
| Duplicate email | `422` `{ code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" }` | inline error on email field, no account created (D7) |
| Validation failure (bad email, password < 8, name < 2) | `400` with message | field-level error; client mirrors rules for immediacy, server is authoritative |
| DB unavailable | `5xx` generic | generic error summary; no partial account (transaction, D3/§3) |

Client mirrors: name ≥ 2 chars, email format, password ≥ 8 chars (better-auth defaults). Authorization: endpoint is public (PM-001) — authorization-failure tests do not apply here; they start with the role-gated steps.

## 5. Page `/signup`

- `web/app/signup/page.tsx` (server) — guest shell (wordmark header + footer, same tokens as the homepage) + `<SignupForm />`.
- `web/components/signup-form.tsx` (client) — name/email/password, `noValidate` with manual validation following the `search-form` pattern: error summary with anchor links, `aria-invalid` + `aria-describedby`, focus first invalid field, values preserved on error, pending state disables submit. Submits via `fetch` to `/api/auth/sign-up/email` (proxied, same-origin), maps the §4 responses, `router.push("/")` on success.
- Guest header nav: the homepage header now carries a gold **Sign in** button (top right, `ml-auto`) linking to `/login`, added at your request after step 2. No `/signup` link yet — a sign-up link lands with the auth shell step. The form's "Sign in" cross-link arrived with step 2 (§7). Update (2026-12-09): `session-header.md` replaced the per-page headers with one shared component — guests see the Sign in button on every page (including `/login`/`/signup`), signed-in users get the account menu (details · Dashboard · Log out); still no `/signup` link.

## 6. Sign-in contract (WF-002)

`POST /api/auth/sign-in/email` body `{ email, password }`:

| Case | Response | UI behavior |
| --- | --- | --- |
| Valid credentials | `200` `{ token, user }` + session cookie | redirect to validated `returnTo`, else `/` |
| Wrong password **or** unknown email | `401` `{ code: "INVALID_EMAIL_OR_PASSWORD" }` — identical body either way (WF-002 F1) | one generic form error: "Email or password is incorrect…" — never reveals which field was wrong |
| Suspended account with correct password | `403` `{ code: "ACCOUNT_SUSPENDED" }`, no session issued (D9) | support-contact message, inline (WF-002 F2) |
| More than 5 failed attempts / 15 min for one email | `429` `{ code: "RATE_LIMITED", retryAfter }` + `Retry-After` (D10) | countdown message once, submit disabled until elapsed (doc 06 §4.6) |
| Malformed email | `400` `{ code: "INVALID_EMAIL" }` | inline email error |
| DB unavailable | `5xx` generic | generic error summary |

Check order (server): rate limit → credentials → account status (session creation, after password verification) → session. A suspended account with a *wrong* password still gets the generic 401, so status is only revealed to someone holding valid credentials. Authorization: endpoint is public (PM-001) — authorization-failure tests do not apply until the role-gated steps.

## 7. Page `/login`

- `web/app/login/page.tsx` (server, async) — same guest shell as `/signup`; awaits `searchParams` and passes `returnTo` down only when it is a same-origin path (starts with `/`, not `//` — open-redirect guard, server-authoritative). With a `returnTo` present the page shows "Sign in to continue where you left off." so the return path is visible (WF-002 A2, design step 10).
- `web/components/login-form.tsx` (client) — email + password, `noValidate` manual validation following the `search-form` pattern: error summary with anchor links, `aria-invalid` + `aria-describedby`, focus first invalid field, values preserved on error, pending state disables submit, `autoComplete="current-password"`. Maps the §6 responses: 401 → generic credentials error; 403 → server message; 429 → `role="status"` message set once ("Too many attempts. Try again in N seconds.") while the button label ticks (`Retry in Ns`) — the live region is not re-announced every second (doc 06 §4.8). Success → `router.push(returnTo ?? "/")`.
- Cross-links land with this step: the login card links to `/signup`, and `SignupForm` gains the "Already have an account? Sign in" link it was waiting for (§5).

## 8. Test plan (AGENTS 6; `api/` vitest + supertest, `web/` gates)

| Layer | Test | Covers |
| --- | --- | --- |
| Route (integration, auto-skipped without a reachable replica set) | valid signup → 200, session cookie set, `user.role = "passenger"` in the response **and** in the stored document | happy path, D4 default |
| Route (integration) | signup with `role: "admin"` in the body → stored role is still `passenger` | D4 `input: false` (behavioral) |
| Route (integration) | repeat email → 422 `USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL`, user count stays 1 | duplicate (D7), WF-001 F1 |
| Route (integration) | malformed email → 400; password < 8 → 400 `PASSWORD_TOO_SHORT`; name < 2 → 400 `INVALID_NAME` | validation failure (server authoritative) |
| Route (integration) | unknown `/api/auth/*` path → 404 from better-auth, not the app's HTML 404 | wiring |
| Route (integration) | valid sign-in → 200, session cookie set, `user.role` in the response | sign-in happy path (WF-002 S1) |
| Route (integration) | unknown email and wrong password → both 401 with the **same** `code` and `message` | generic 401 (WF-002 F1) |
| Route (integration) | user flagged `status: "SUSPENDED"` in the DB → correct password → 403 `ACCOUNT_SUSPENDED`, no session cookie | suspended (D9, WF-002 F2) |
| Route (integration) | 5 failed sign-ins → next attempt (even with the correct password) → 429 `RATE_LIMITED` with `Retry-After` header and `retryAfter` body field | rate limit (D10, WF-002 F3/T-018) |
| Route (integration) | sign-in with malformed email → 400 `INVALID_EMAIL` | validation failure |
| — | authorization-failure case: not applicable (public endpoint, PM-001) | — |
| Web gates | `npm run lint && npm run typecheck && npm run build` + manual end-to-end signup | page |

Integration tests connect with a 2s server-selection timeout and skip the whole suite when no replica set is reachable (foundation R6 pattern) — they are red-only until one is up.

## 9. Later steps (each waits for its instruction)

1. ~~signup~~ (step 1)
2. ~~sign-in~~ (this step)
3. Session state for the UI (`get-session` as `/auth/me` equivalent), logout, role-aware shell nav
4. Admin dashboard: list users, promote `passenger` → `operator`/`admin`, suspend (T-064 rules, last-admin block)
5. Doc 02 sync: rename `Support` → `operator` across the permission matrix (pending your approval)
6. Email verification + password reset (MQ-004) — separate instruction; `UNVERIFIED` blocking (WF-002 A1) rides along

## 10. Dependencies added / touched (AGENTS 7)

`api/` deps: `better-auth` (auth engine — required by the task), `@better-auth/mongo-adapter` (official MongoDB adapter). `web/` deps: none — both steps submit with plain `fetch`, no client SDK needed.

Housekeeping required by the install: removed `"@eslint/ts"` from `api/package.json` (package does not exist on npm, not in the lockfile, not imported — it blocked every `npm install`) and declared `@eslint/js` (imported by `eslint.config.js` but previously undeclared, so npm pruned it as extraneous).
