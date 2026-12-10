# Feature: Booking entry (`/bookings/new/seats`)

Status: stub approved via the select-train task instruction (2026-12-11). The `/search` results page's **Book this train** CTA now lands here instead of `/search/advanced` (search.md updated in the same change); the page server-renders the selected train + journey and offers **Back to search results** to the previous search. Seat selection, passengers, and payment (docs/06 §6 wizard steps 1–3) are not built yet.

## 1. Goal

Take a user who picked a train on `/search` into the booking flow without losing their search (WF-004 entry): one page confirming which train and journey is being booked, one clear way back to the same search results.

## 2. Route contract

- URL built by the **Book this train** link: `/bookings/new/seats?train=<id>&from=…&to=…&date=…` — train id + station slugs + `YYYY-MM-DD` (docs/06 §6 wizard step 1).
- Public page, no auth — booking creation enforces the session later (WF-004 F1 lands with the bookings module).
- Validation happens server-side at the boundary, before any fetch:
  - `from`/`to`/`date` via `readSearchQuery` (`web/lib/search.ts`) — the same contract as `/search` §2; any failure → error state, **no fetch**;
  - `train` must be a single non-empty string — missing/empty → error state, **no fetch**.
- Valid params → `fetchTrains()` (`web/lib/trains.ts`, `cache: "no-store"`, 4s timeout). The selected train is the row whose `id` equals `train` **within the route-matched rows** (`matchRoute`) — an unknown id or a train on another route → error state; never a fabricated journey.
- Rendering: `SiteHeader` + `<main>` + footer (same chrome as `/search`), one `h1` "Book your journey", a card with the journey (station names, date label) and the selected train (name, mono number, stored departure–arrival times, fare, seats), then **Back to search results** → `/search?from=…&to=…&date=…`.
- The back link is rebuilt from the **validated** query, never from raw params/referrer. Because the whole flow is link navigation, browser Back also returns to the results page with the query intact; `/search` re-validates the query and re-renders the previous search (search.md §2).
- `date` drives display only (`dateLabel`) — trains carry no per-date data (same as `/search`).

## 3. States (required)

| State | Trigger | Rendering |
| --- | --- | --- |
| Booking ready | valid params + train found in the route | journey card + **Back to search results** link to `/search?…` |
| Error | invalid/missing param, unknown or off-route train id, fetch failure | `role="alert"` panel: "We couldn't start your booking" + **Back to search results** (same `/search?…` URL, shown only when the query is valid) + **Change search**/**Start a new search** (`/`) |

No loading state — the page server-renders the finished result (same as `/search`).

## 4. Data

Live `GET /api/trains` only (`fetchTrains`) — the card shows the DB row's values (`ticketPrice`, `availableSeats`, stored times). No fixtures, no fabricated rows.

## 5. Authorization

Public read — nothing to gate on this page; the trains endpoint is public (PM-022), no cookie forwarding. Session checks land with booking creation (PM-011).

## 6. Out of scope (this task)

- Seat selection, class tabs, coach/seat map, hold countdown, passenger form, payment, step indicator — docs/06 §8–§10; a later approved task turns this entry page into wizard step 1.
- Creating a booking (`POST /bookings`), fare re-confirm, availability `asOf`.
- Sold-out gating on this URL — the results page already disables the CTA for sold-out trains (search.md §4).
- A select CTA on `/search/advanced` rows (search-advanced.md §5).

## 7. Test plan (AGENTS 6)

- `web/tests/app/bookings/new/seats/page.test.tsx` — happy path: valid params + matching train → journey card with train name/number/times/fare/seats + Back link carrying `from`/`to`/`date`, fetch called `no-store` · unknown train id → error panel, no train details · train on another route → error (route match) · fetch failure → error panel · missing `train` param → error and **no fetch** (validation failure) · invalid `from` → error and **no fetch**. Authorization: public, no session needed (same contract as the search pages). Gates: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`.
- `web/tests/app/search/page.test.tsx` — Book this train links target `/bookings/new/seats` and carry `train=<id>` with the search params.
- Manual: home → popular route → Book this train → booking page shows that journey → Back to search results → the same results; hand-edited bad params → error panel.
