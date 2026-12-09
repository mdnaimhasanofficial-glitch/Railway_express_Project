# Feature: Dashboard (`dashboard`)

Status: approved via the dashboard task instructions (2026-12-09, expanded same day — role gating + an API for every nav router added same day; Trains page + admin-gated `POST /api/trains` added same day).

## 1. Goal

The dashboard shell: a layout with the role-filtered navigation (docs/06 §13) plus the first working pages — **Users**, where a role (`passenger` | `operator` | `admin`) can be assigned to any account, and **Trains**, where an admin adds a train to the database and everyone with the nav link sees the live list. Every nav router now has a real API over live collections (no fabricated data); page content for the remaining nav pages lands one by one later.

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
| D8 | **Trains page** (user: "create a form to take train related information to the database … use shadcn for ui"): the page renders the real `GET /api/trains` list for every role that sees the nav link (admin + operator, PM-022) and the shadcn **Add train** form only for admin — `POST /api/trains` now runs `requireRole('admin')` (PM-020 `train.manage`, WF-008) and the Mongoose schema validates the body (required fields, unique `trainNumber`, `min: 0`); success → 201 + the list refreshes, failure → the API's `message` shown inline. `PATCH`/`DELETE /api/trains/:id` are untouched until train editing lands (§7). |

## 3. API

Envelope follows the existing `{ success, message, data }` convention. Every route below runs `requireRole` at the boundary (D6), except `GET /api/trains`, which stays public (PM-022).

| Route | Roles | Behaviour |
| --- | --- | --- |
| `GET /api/trains` | public (PM-022) | Full train list rendered by the Trains page (D8): `trainName`, `trainNumber`, `source`, `destination`, `departureTime`, `arrivalTime`, `ticketPrice`, `availableSeats`, `isActive`. |
| `POST /api/trains` | admin (PM-020) | Creates a train from the dashboard form (D8). Missing/invalid fields or a duplicate `trainNumber` → 400 with the error `message`; success → 201 with the new train. |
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
- `web/lib/trains.ts` — `DashboardTrain` type + `readTrains` payload narrowing (users pattern: `unknown` → typed rows, bad entries skipped, failure → `[]`).
- `web/app/dashboard/trains/page.tsx` (async server) — header, then fetches `GET ${API_URL}/api/trains` (public, so no cookie forwarding; `no-store`, 4 s timeout, narrowing) and renders `TrainList`; the `TrainForm` mounts only when `role === "admin"` (PM-020 — UI convenience, the API enforces the same rule).
- `web/app/dashboard/trains/train-list.tsx` — table (train number + name, route with a gold direction arrow, departure/arrival, ৳ fare, seats, active status) and a "No trains yet." empty state.
- `web/app/dashboard/trains/train-form.tsx` (client) — shadcn `Card`/`Label`/`Input`/`Checkbox`/`Button`; native `required`/`min` constraints on the inputs; submit `POST /api/trains` with a JSON body (numbers sent as numbers); success → form resets + `router.refresh()` so the server-rendered list re-fetches, failure → inline `role="alert"` with the API's `message` (role-manager pattern).
- `web/components/user-menu.tsx` — Dashboard link rendered only when `hasDashboardAccess(user.role)` (D2).

## 5. Files

| File | Change |
| --- | --- |
| `docs/features/dashboard.md` | this doc |
| `api/src/shared/roles.ts`, `api/src/shared/authz.ts` | role vocabulary + `requireRole` middleware (D6) |
| `api/src/shared/db/database.ts` | `getDatabase()` lazy handle (getAuth pattern) |
| `api/src/modules/users/users.routes.ts`, `users.controller.ts`, `users.service.ts` | module (§3), routes now `requireRole('admin')` |
| `api/src/modules/train/train.routes.ts`, `train.controller.ts`, `train.service.ts` | `GET /api/schedules`; `POST /api/trains` now `requireRole('admin')` (D8) |
| `api/tests/modules/train/train.routes.test.ts` | create gating + validation tests (§6) |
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
| `web/lib/trains.ts` | `DashboardTrain` + `readTrains` narrowing (§4) |
| `web/app/dashboard/trains/page.tsx`, `train-list.tsx`, `train-form.tsx` | Trains page (§4) |
| `web/components/ui/card.tsx`, `input.tsx`, `label.tsx`, `checkbox.tsx` | shadcn components for the form (D8, CLI-added) |
| `web/components/user-menu.tsx` | conditional Dashboard link (§4) |
| `web/tests/lib/dashboard.test.ts` | nav filtering (§6) |
| `web/tests/app/dashboard/trains.test.tsx` | Trains page render + form gating (§6) |
| `web/tests/lib/session.test.ts`, `web/tests/components/site-header.test.tsx`, `web/tests/app/dashboard.test.tsx`, `web/tests/app/dashboard/users.test.tsx` | updated for `role` + gates (§6) |
| `docs/features/session-header.md` | Dashboard link now role-conditional |

## 6. Test plan (AGENTS 6)

- **API** (`supertest` + Atlas replica set, `runIf` skip without DB — auth test pattern):
  - `tests/shared/authz.test.ts` — every gated route × {no session → 401, passenger → 403, operator → 200/403, admin → 200/403} per the §3 role table; overview returns the four real counts (numbers, not fabricated rows); each list endpoint returns an array.
  - `tests/modules/users/users.routes.test.ts` — 401 without session, 403 for passenger, admin lists a freshly signed-up account as `passenger` · admin `PATCH passenger → operator` persists in the `user` collection · invalid role → 400, nothing stored · unknown id → 404. Happy path, validation failure, authorization failure — all three covered.
  - `tests/modules/train/train.routes.test.ts` — `POST /api/trains`: 401 without session, 403 for passenger and operator, admin → 201 and the train shows up in `GET /api/trains` (happy path) · missing required fields → 400 and nothing stored · duplicate `trainNumber` → 400 (validation failure) · `GET /api/trains` → 200 array with no session (public, PM-022); created trains are deleted in teardown.
- **Web**: nav filtering (admin 7, operator 5 without Users/Audit, passenger 0; `hasDashboardAccess`) · layout renders header + nav for admin, operator subset only, guest/passenger → `redirect("/")` · users page renders accounts for admin with cookies forwarded, operator/guest → `redirect("/dashboard")` · trains page renders fetched trains and the add-train form for admin, list **without** the form for operator, API failure → "No trains yet." empty state · session `role` narrowing (invalid → passenger) · header fixtures carry roles.
- **Gates:** `npm test` in `web/` and `api/`, `npm run typecheck`, `npm run lint` in both, `npm run build` in `web/`.
- **Manual:** sign in per role → header Dashboard link and nav subset match D2; direct `/dashboard/users` as operator → lands on `/dashboard`; API calls per role return 200/401/403 as per §3; `/dashboard/users` change a role → row updates and survives reload; API stopped → empty state.

## 7. Out of scope

- Last-admin self-demotion block, suspend + session revoke, create staff account, audit **writers** (T-064/T-070, WF-010) — the audit list API exists but stays empty until the actions that log land.
- `PATCH`/`DELETE /api/trains/:id` — train editing/deleting UI doesn't exist yet; both writes need the same `requireRole('admin')` gate (PM-020) when WF-008 editing lands.
- Content for the other nav pages (Schedules, Bookings, Refunds, Audit) and dashboard widgets (docs/06 §13) — APIs ready, pages land one by one.
- `/admin` rename (D1), role/status filters + pagination on the users list, editing/deleting trains from the Trains page (the form only creates).
