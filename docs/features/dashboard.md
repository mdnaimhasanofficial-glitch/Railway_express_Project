# Feature: Dashboard (`dashboard`)

Status: approved via the dashboard task instructions (2026-12-09, expanded same day — role gating + an API for every nav router added same day).

## 1. Goal

The dashboard shell: a layout with the role-filtered navigation (docs/06 §13) plus the first working page — **Users**, where a role (`passenger` | `operator` | `admin`) can be assigned to any account. Every nav router now has a real, read-only API over live collections (no fabricated data); page content beyond Users lands one by one later.

## 2. Decisions (user, 2026-12-09)

| # | Decision |
| --- | --- |
| D1 | Route tree stays under `/dashboard` (session-header D2): `/dashboard`, `/dashboard/users`, … docs/06 §13 lists `/admin/*` — the rename is confirmed with the real admin feature, and the nav paths live in one list (`web/lib/dashboard.ts`) as the single place to update. |
| D2 | **Nav is role-filtered** (user-confirmed, docs-based): **admin** = all 7 links (Overview, Trains, Schedules, Bookings, Refunds, Users, Audit); **operator** = Overview, Trains, Schedules, Bookings, Refunds (no Users — PM-042, no Audit — PM-041); **passenger** = no dashboard at all — header Dashboard link hidden and `/dashboard` redirects to `/` (PM-040 dashboard.view: passenger ✘). |
| D3 | **Superseded by D6** — gating landed the same day: layout, users page, and every API route are now role-gated server-side. |
| D4 | Role change is one allow-listed route, `PATCH /api/users/:id/role`, body `{ role }` only — the PM-007 / T-02.2 mass-assignment rule (docs/07); no role field exists on any other mutation. |
| D5 | Roles are `passenger` \| `operator` \| `admin` (auth.md D3). The API reads/writes better-auth's `user` collection directly (raw driver, no second Mongoose model over better-auth's data). |
| D6 | **Server-side gating everywhere** (user: "routes and links protected for those roles only"): `requireRole(...)` middleware in `api/src/shared/authz.ts` runs better-auth's own `getSession` per request — 401 without a session, 403 with the wrong role (WF-010 F1). The web gates `/dashboard` in the layout (guest/passenger → `redirect("/")`) and `/dashboard/users` in the page (non-admin → `redirect("/dashboard")`); the UI is never the only gate (AGENTS 5). Role vocabulary lives in `api/src/shared/roles.ts` + `web/lib/users.ts` (one per process, same strings). |
| D7 | **An API for every nav router, now** (user: "sob router ar jonne api banao, no need dummy data"): read-only endpoints over the real doc 05 collections — `journeys`, `bookings`, `payments`, `refunds`, `auditLogs`. Collections that do not exist yet simply return empty/0; nothing is fabricated. Trains (`GET /api/trains`, public per PM-022) and Users already had APIs. |

## 3. API

Envelope follows the existing `{ success, message, data }` convention. Every route below runs `requireRole` at the boundary (D6); `GET /api/trains` stays public (PM-022).

| Route | Roles | Behaviour |
| --- | --- | --- |
| `GET /api/users` | admin (PM-042) | All accounts, newest first: `{ id, name, email, role, status }`. Missing/invalid `role` reads as `passenger`, missing `status` as `UNVERIFIED` (doc 05 defaults). |
| `PATCH /api/users/:id/role` | admin (PM-007) | Zod `z.enum` on the body (unknown keys → 400). Valid id + user → 200 with the updated account; unknown/invalid id → 404 (WF-010 F2); DB failure → 500. |
| `GET /api/dashboard/overview` | admin, operator (PM-040) | Widget counts (docs/06 §13) over live collections: `tripsToday` (journeys departing the current UTC day — MQ-021), `paymentExceptions` (payments `UNKNOWN`/`AMOUNT_MISMATCH`), `refundQueue` (bookings `REFUND_PENDING` + refunds `FAILED`), `expiringHolds` (`PENDING_PAYMENT` bookings with `holdExpiresAt` within the hour). |
| `GET /api/schedules` | admin, operator | Read-only schedule list from `journeys` (doc 05 §3.4): `{ id, trainNumber, serviceDate, status, soldSeats }`, newest first, limit 100. |
| `GET /api/bookings` | admin, operator (PM-014) | Oversight list from `bookings`: `{ id, pnr, status, serviceDate, od, fare, createdAt }` — no passenger NID fields, newest first, limit 100. |
| `GET /api/payment/refunds` | admin, operator | Refund queue from `refunds` (doc 05 §3.8): `{ id, paymentId, bookingId, amountMinor, status, reason, actor, attemptCount, nextRetryAt, createdAt }`, newest first, limit 100. |
| `GET /api/audit` | admin (PM-041) | Append-only trail from `auditLogs`: `{ id, actorId, actorRole, action, target, reason, requestId, at }`, newest first, limit 100. |

Module layout: users → `modules/users/` (unchanged); schedules → `modules/train/`; refunds → `modules/payment/`; bookings, audit, dashboard overview → new `modules/bookings/`, `modules/audit/`, `modules/dashboard/` (one folder per feature, `docs/README.md`). Collection access is lazy (`getDatabase()` in `shared/db/database.ts`, `getAuth` pattern — tests assemble the app without a database); controllers stay thin (parse → authorize → call → respond).

## 4. Web

- `web/lib/session.ts` — `SessionUser` now carries `role: UserRole`; missing/invalid role narrows to `passenger` (least privilege, PM-040).
- `web/lib/dashboard.ts` — the single nav list `DASHBOARD_NAV` with per-role visibility, `dashboardNavFor(role)`, `hasDashboardAccess(role)` (D2). Pure module (no `"use client"`), imported by server layout and client menu alike.
- `web/app/dashboard/layout.tsx` (async server) — fetches the session; guest or passenger → `redirect("/")` (PM-040); passes `dashboardNavFor(role)` to the nav.
- `web/app/dashboard/dashboard-nav.tsx` (client) — renders the `items` prop the layout filtered, `usePathname` for `aria-current="page"` + active styling.
- `web/app/dashboard/page.tsx` — Overview placeholder (widgets: docs/06 §13, later).
- `web/app/dashboard/users/page.tsx` (async server) — admin guard first (non-admin → `redirect("/dashboard")`), then fetches `GET ${API_URL}/api/users` **forwarding the request cookies** (the API is gated — `lib/session.ts` pattern: `no-store`, 4 s timeout, unknown-narrowing payload; failure → empty list → empty state) and renders `RoleManager`.
- `web/app/dashboard/users/role-manager.tsx` (client) — table (name, email, status, role `<select>`); changing a select `PATCH`es the role and only then updates the row (failure reverts the select and shows an inline `role="alert"` error). Select options are the fixed role list, so the value is re-narrowed, never cast.
- `web/components/user-menu.tsx` — Dashboard link rendered only when `hasDashboardAccess(user.role)` (D2).

## 5. Files

| File | Change |
| --- | --- |
| `docs/features/dashboard.md` | this doc |
| `api/src/shared/roles.ts`, `api/src/shared/authz.ts` | role vocabulary + `requireRole` middleware (D6) |
| `api/src/shared/db/database.ts` | `getDatabase()` lazy handle (getAuth pattern) |
| `api/src/modules/users/users.routes.ts`, `users.controller.ts`, `users.service.ts` | module (§3), routes now `requireRole('admin')` |
| `api/src/modules/train/train.routes.ts`, `train.controller.ts`, `train.service.ts` | `GET /api/schedules` |
| `api/src/modules/payment/payment.route.ts`, `payment.controller.ts`, `payment.service.ts` | `GET /api/payment/refunds` (before `/:id`) |
| `api/src/modules/dashboard/`, `api/src/modules/bookings/`, `api/src/modules/audit/` | new modules (§3) |
| `api/src/app.ts` | mount `/api/users`, `/api/dashboard`, `/api/bookings`, `/api/audit` |
| `api/tests/helpers.ts` | `createRoleSession` (sign-up + direct DB role promotion) |
| `api/tests/shared/authz.test.ts` | role matrix over all gated routes (§6) |
| `api/tests/modules/users/users.routes.test.ts` | admin session + 401/403 cases (§6) |
| `web/lib/session.ts` | `role` on `SessionUser` |
| `web/lib/dashboard.ts` | role→nav config (D2) |
| `web/app/dashboard/layout.tsx`, `dashboard-nav.tsx` | role redirect + filtered nav (§4) |
| `web/app/dashboard/users/page.tsx` | admin guard + cookie forwarding (§4) |
| `web/components/user-menu.tsx` | conditional Dashboard link (§4) |
| `web/tests/lib/dashboard.test.ts` | nav filtering (§6) |
| `web/tests/lib/session.test.ts`, `web/tests/components/site-header.test.tsx`, `web/tests/app/dashboard.test.tsx`, `web/tests/app/dashboard/users.test.tsx` | updated for `role` + gates (§6) |
| `docs/features/session-header.md` | Dashboard link now role-conditional |

## 6. Test plan (AGENTS 6)

- **API** (`supertest` + Atlas replica set, `runIf` skip without DB — auth test pattern):
  - `tests/shared/authz.test.ts` — every gated route × {no session → 401, passenger → 403, operator → 200/403, admin → 200/403} per the §3 role table; overview returns the four real counts (numbers, not fabricated rows); each list endpoint returns an array.
  - `tests/modules/users/users.routes.test.ts` — 401 without session, 403 for passenger, admin lists a freshly signed-up account as `passenger` · admin `PATCH passenger → operator` persists in the `user` collection · invalid role → 400, nothing stored · unknown id → 404. Happy path, validation failure, authorization failure — all three covered.
- **Web**: nav filtering (admin 7, operator 5 without Users/Audit, passenger 0; `hasDashboardAccess`) · layout renders header + nav for admin, operator subset only, guest/passenger → `redirect("/")` · users page renders accounts for admin with cookies forwarded, operator/guest → `redirect("/dashboard")` · session `role` narrowing (invalid → passenger) · header fixtures carry roles.
- **Gates:** `npm test` in `web/` and `api/`, `npm run typecheck`, `npm run lint` in both, `npm run build` in `web/`.
- **Manual:** sign in per role → header Dashboard link and nav subset match D2; direct `/dashboard/users` as operator → lands on `/dashboard`; API calls per role return 200/401/403 as per §3; `/dashboard/users` change a role → row updates and survives reload; API stopped → empty state.

## 7. Out of scope

- Last-admin self-demotion block, suspend + session revoke, create staff account, audit **writers** (T-064/T-070, WF-010) — the audit list API exists but stays empty until the actions that log land.
- Content for the other nav pages (Trains, Schedules, Bookings, Refunds, Audit) and dashboard widgets (docs/06 §13) — APIs ready, pages land one by one.
- `/admin` rename (D1), role/status filters + pagination on the users list.
