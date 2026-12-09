# Feature: Session-aware header (`session-header`)

Status: approved via the session-header task instruction (2026-12-09).

## 1. Goal

After sign-in, every page shows the user's details top right: avatar (their image when they have one, a placeholder circle when they don't) plus name, opening a dropdown with the account details, a **Dashboard** link (admin/operator only — PM-040 hides it for passengers, [dashboard](./dashboard.md) D2), and **Log out** (docs/06 §3 account menu). Guests keep the gold **Sign in** button. One shared header component replaces the four inline page headers.

## 2. Decisions (user, 2026-12-09)

| # | Decision |
| --- | --- |
| D1 | Top right = avatar + name + dropdown (details · Dashboard · Log out), not an inline-only row. |
| D2 | Dashboard is a **link only** in this feature; the page itself landed in the [dashboard](./dashboard.md) feature (2026-12-09), so the link resolves to `/dashboard`. Label is "Dashboard" (docs/06 §3); docs/06 §2 currently lists `/account` for the passenger dashboard — any route rename updates `user-menu.tsx` and the dashboard nav together. The link renders only when `hasDashboardAccess(user.role)` (dashboard doc D2: passengers have no dashboard — PM-040). |
| D3 | The shared header renders on **all** existing pages: `/`, `/search`, `/login`, `/signup`. |
| D4 | `web/` gains **vitest** (dev dependency) — closes the "no test runner" open item in homepage/search test plans. |

## 3. Session source (server-side)

ADR-0005 §6: session state for the UI comes from one server-derived source, nothing in the client bundle. There is no `/auth/me` endpoint yet (better-auth owns `/api/auth/*`, auth module), so the source is better-auth's existing `GET /api/auth/get-session`:

- `web/lib/session.ts` → `getSessionUser(): Promise<SessionUser | null>`: reads the incoming request cookies (`next/headers` `cookies()`, async in Next 16), forwards them as the `cookie` header to `${API_URL}/api/auth/get-session` (`API_URL` env, same default as `next.config.ts`), `cache: "no-store"`, 4 s `AbortSignal` timeout.
- Payload is `unknown` and narrowed with type guards (no `as`): `{ session, user }` with `user.name`/`user.email` strings; `image` a non-empty string or else `null`. `null` payload (no session) → `null`.
- **Any failure → `null` (guest):** no cookie, non-OK response, timeout, network error, malformed payload. A dead API degrades the header to the guest state, never blocks a page render.

```ts
interface SessionUser {
  name: string
  email: string
  image: string | null
}
```

`image` comes from the better-auth user record; nothing sets it today (email/password signup has no avatar), so production runs the placeholder path until image upload or OAuth lands.

## 4. Header states

`web/components/site-header.tsx`:

- `SiteHeader` (async server component): fetches `getSessionUser()` → renders `Header`.
- `Header` (sync, exported for tests): identical markup to the current shells — deep-teal bar, gold `TrainFront` wordmark wrapped in a `Link` to `/` (login/signup pattern; home/search wordmark becomes a link too — docs/06 §3 "logo → /").
  - **Guest:** gold **Sign in** button → `/login` (unchanged). Per D3 it now also appears on `/login` and `/signup`.
  - **Signed in:** `<UserMenu user={…} />` at `ml-auto`.

Rendered by each of the four pages at the top of its existing `min-h-svh` root div (the layout stays untouched — the header must stay inside that wrapper or the page grows a permanent 64 px scrollbar).

`web/components/user-menu.tsx` (client component):

- **Trigger:** button with avatar + name + chevron, `aria-expanded`/`aria-controls`, focus-visible ring; closes on Escape (focus returns to trigger), outside click, or any item click.
- **Avatar:** `user.image` → `<img src alt="">` (decorative, name is adjacent); otherwise a gold-tinted circle placeholder with a lucide `User` icon. Plain `<img>` with a justified `eslint-disable`: `next/image` would need remote-host config for arbitrary user image URLs (none exist yet — no new config, no new dependency).
- **Dropdown:** ink card (`#172B35`, same board palette) containing name + email block, **Dashboard** link (`href="/dashboard"`, D2 — rendered only for roles with dashboard access), **Log out** button → `POST /api/auth/sign-out` (better-auth endpoint already mounted; no API change) then client navigation to `/` via `router.push` (the cleared session cookie makes the RSC re-render the guest header). Sign-out failure shows an inline error and keeps the session.

Disclosure pattern (`aria-expanded` + panel), not `role="menu"` — items are a plain link/button, so no menu-arrow-key contract is implied.

## 5. Files

| File | Change |
| --- | --- |
| `docs/features/session-header.md` | this doc |
| `web/lib/session.ts` | new — `getSessionUser`, `SessionUser` |
| `web/components/site-header.tsx` | new — `SiteHeader` + `Header` |
| `web/components/user-menu.tsx` | new — trigger + dropdown + sign-out |
| `web/app/page.tsx`, `web/app/search/page.tsx`, `web/app/login/page.tsx`, `web/app/signup/page.tsx` | inline `<header>` replaced by `<SiteHeader />` |
| `web/vitest.config.ts`, `web/package.json` | new runner config + `test` script + vitest dev dependency (D4) |
| `web/tests/lib/session.test.ts`, `web/tests/components/site-header.test.tsx` | tests (§7) |
| `docs/features/homepage.md` §6, `docs/features/auth.md` §6, `docs/features/search.md` §7 | point the "session-aware header / guest header" notes at this feature |

## 6. Validation & authorization

- Session claims are read and narrowed on the server only; the client receives `name`/`email`/`image` as props and can never assert a session (AGENTS 5).
- The dropdown is UI convenience: authorization for `/dashboard` and every other route stays server-side when those features land (docs/06 §3).
- Log out revokes the session server-side (better-auth deletes the session record and clears the cookie), not just client state.

## 7. Test plan (AGENTS 6)

Runner: vitest in `web/` (D4), tests under `web/tests/` mirroring source paths; `renderToStaticMarkup` for markup assertions (no jsdom — keeps the dependency addition to vitest alone).

- **`tests/lib/session.test.ts`** (mocked `next/headers` + `fetch`): happy path returns name/email/image and forwards cookies to the right URL · `image: null` → `null` image · no cookie → `null` without calling fetch · non-OK response → `null` · fetch rejection (API down) → `null` · payload missing `name` (validation failure) → `null`.
- **`tests/components/site-header.test.tsx`**: guest → Sign in link, no avatar · user with image → `<img src>` + name, no Sign in · user without image → placeholder, no `<img>` · UserMenu initially closed → no Dashboard/Log out in markup · fixtures carry a `role` (link visibility itself is unit-tested in `tests/lib/dashboard.test.ts`).
- **Gates:** `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`.
- **Manual:** sign in → details top right on all four pages; placeholder shown today (no user images exist yet); dropdown opens/closes via click, Escape, outside click; Log out clears the session and lands on `/`; API stopped → header degrades to guest; 360/768/1440 px, dark mode.

## 8. Out of scope

- The profile page, `/account` route decision (the `/dashboard` page itself landed in [dashboard](./dashboard.md)).
- Setting/uploading a user image — no endpoint or field input exists; this feature only renders `image` when present.
- Responsive nav collapse to a Sheet (docs/06 §3), nav items Search/My bookings, `/signup` link in the header.
