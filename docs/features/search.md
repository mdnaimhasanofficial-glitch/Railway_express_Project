# Feature: Search results (`/search`)

Status: approved via the search-results task instruction (2026-12-08). Updated 2026-12-09 — fixture journeys removed: the results are live `GET /api/trains` rows filtered by the route server-side. Updated 2026-12-11 — **Book this train** navigates to the booking entry page `/bookings/new/seats` with the train id + search params (booking.md), instead of `/search/advanced`. Per-class fares/duration stay deferred with the real search endpoint.

## 1. Goal

Compare trains for an origin/destination/date and pick one (docs/06 §7, WF-003). Scanability first: aligned departure/arrival columns, fare + seat chips, one clear select CTA per row. The rows come from the database, never fixtures.

## 2. Route contract

- URL built by the homepage form: `/search?from=…&to=…&date=…` (station slugs, `YYYY-MM-DD`).
- `web/lib/search.ts` parses + validates the query server-side: both stations known (`STATIONS`), `from ≠ to`, valid calendar date, not in the past. Any failure → **API error** state (same panel the client uses on load failure). No backend call on an invalid query.
- Valid query → teal summary band (`h1` route, journey date, "All times Bangladesh Standard Time (UTC+6)") + results region.
- The page then fetches `${API_URL}/api/trains` server-side (`cache: "no-store"`, 4s timeout — `fetchTrains`, `web/lib/trains.ts`) and keeps the rows matching the route (`matchRoute`, `web/lib/search.ts`: `source`/`destination` equal the query's station names), sorted by departure (times parsed for `HH:MM` ± `AM/PM`). Fetch failure → API-error state with **Try again** (re-GETs the same search URL) + Change search.
- **Book this train** → `/bookings/new/seats?train=<id>&from=…&to=…&date=…` — the booking entry page validates the query + train id server-side, shows the selected journey, and links back to this same search (booking.md §2). `/search/advanced` stays reachable from the home page's "Search trains" form.

## 3. States (required)

| State | Trigger | Rendering |
| --- | --- | --- |
| Results found | ≥ 1 matching train with a seat | bordered list of `<article>` rows, status line announces count, sorted by departure |
| No results | no train on that route | empty panel: "No trains on {date}" + Change search CTA |
| Sold out | matching trains exist, all `availableSeats` 0 | muted banner (all sold out) above the list; CTA reads "Sold out" and is disabled |
| API error | invalid query (server) or fetch failure | `role="alert"` panel: "We couldn't load trains" + Try again (same search URL, fetch failure only) + Change search |

No loading state — the page server-renders the finished result (no in-flight client request).

## 4. Result row

`<ul>` of `<li><article>`; three columns ≥ md, stacked < md:

1. **Times** — departure/arrival exactly as stored (`07:00 AM`, `19:30`) with station names + track-line motif (homepage motif). No duration — stored times mix 12h/24h; it lands with the search endpoint.
2. **Identity** — train name + mono number; chips from the DB row: fare (`৳500` from `ticketPrice`) and seats (`120 seats` / `Sold out` from `availableSeats`). No class breakdown — the train API has one fare, no per-class data yet.
3. **Fare + CTA** — `from ৳500` (`ticketPrice`), **Book this train** link (`h-11`, descriptive `aria-label` containing the visible label, WCAG 2.5.3) → `/bookings/new/seats?train=<id>&from=…&to=…&date=…`. Sold-out train → disabled button, label "Sold out".

## 5. Data

Live `GET /api/trains` (`fetchTrains`, `web/lib/trains.ts`) — the fixture journeys are gone. The page filters the rows to the query's route (`matchRoute`, `web/lib/search.ts`) and sorts by departure. Fares/seat counts are the DB values (`ticketPrice`, `availableSeats`); per-class fares stay server-computed when the endpoint lands (BR-056).

## 6. Accessibility

docs/06 §14: one `h1`, ordered headings, landmarks, polite `role="status"` for count/loading, `role="alert"` for errors, times as text, chips wrap at 360px, touch targets ≥ 44px, `prefers-reduced-motion` (skeleton pulse disabled), tokens only (light + dark).

## 7. Out of scope

- Filter rail, sort control, `asOf`/refresh (docs/06 §7) — land with the real endpoint.
- Per-class chips and duration — the train API carries one fare and mixed 12h/24h times; both land with the search endpoint.
- `GET /stations`, combobox typeahead — land with the stations endpoint. The session-aware header landed in `session-header.md` (2026-12-09).
- The booking flow beyond its entry page (seat selection, passengers, payment) — landing there is booking.md; the wizard steps are a later task.

## 8. Test plan (AGENTS 6)

- `web/tests/app/search/page.test.tsx` — valid query + matching trains → rows, status count, fare/seats chips, Book this train link targeting `/bookings/new/seats` with the train id + params, route filter hides other routes, departure order (AM/PM-aware) · no trains → empty panel · sold out → disabled CTA · fetch failure → error panel with Try again + Change search · invalid query → error panel and **no** fetch (validation failure). Gates: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`.
- Manual: home → popular route → DB rows with a working Book this train link to `/bookings/new/seats` (and back to the same search); a route with no trains → empty panel; stop the API → error panel, Try again re-GETs the search.
