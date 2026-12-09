# Feature: Dashboard placeholder (`dashboard`)

Status: approved via the dashboard task instruction (2026-12-09).

## 1. Goal

Make the header's **Dashboard** link (session-header D2) resolve instead of 404: `/dashboard` renders a minimal page with the shared header and a heading. What a user can do there, and which links differ per role (passenger/support/admin), is specified later — this feature only creates the route.

## 2. Decisions (user, 2026-12-09)

| # | Decision |
| --- | --- |
| D1 | Route is `/dashboard` — the single place session-header D2 points at; `/account` (docs/06 §2) stays undecided until the real dashboard feature lands. |
| D2 | No content, no data, no role-based links yet — heading + note only. |
| D3 | No auth gate yet: the page renders for guests too. Server-side authorization lands with the real dashboard feature (AGENTS 5), not on an empty page. |

## 3. Files

| File | Change |
| --- | --- |
| `docs/features/dashboard.md` | this doc |
| `web/app/dashboard/page.tsx` | new — placeholder page (`SiteHeader` + heading) |
| `web/tests/app/dashboard.test.tsx` | test (§4) |

## 4. Test plan (AGENTS 6)

- **`tests/app/dashboard.test.tsx`**: page renders the Dashboard heading and the shared header (session mocked to guest).
- **Gates:** `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`.

## 5. Out of scope

- Role-based dashboard content, links, and authorization (user will specify later).
- `/account` route decision (docs/06 §2).
