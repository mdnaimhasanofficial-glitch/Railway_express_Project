# Feature: Advanced search (`/search/advanced`)

Status: stub approved via the detailed-search task instruction (2026-12-09); same day — the page renders the search form **prefilled** from the query params, loads the trains, and shows the **total count** with the **result rows that match the From/To search**. Date matching and the search execution are still deferred. Updated 2026-12-11 — every result row with a full From/To/Date query carries a **Book this train** CTA to the booking entry page `/bookings/new/seats` (booking.md); an incomplete query renders info-only rows.

## 1. Goal

The landing page for **detailed train search**: the home page's "Search trains" button navigates here instead of running the quick search. The page shows the shared search form (`web/components/search-form.tsx`) with From/To/Journey date filled in from the URL, so what the user entered on the home page is visible and editable here. On load it fetches the train list (public `GET /api/trains`), keeps only the rows **matching the From/To of the search**, and shows their total count with one result row per train. The journey date does not filter yet — trains carry no per-date data.

## 2. Route contract

- `GET /search/advanced` — public page, no auth.
- On render the page fetches `${API_URL}/api/trains` server-side (`cache: "no-store"`, 4s timeout — same contract as the Trains roster, dashboard doc §4) and shows the **total count** plus a **results list** under the form (`Results` section, `h2`):
  - valid envelope → the well-formed rows (`readTrainsOrNull`, `web/lib/trains.ts`), then **matched against the search**: `from` present → `source` must equal `stationName(from)`; `to` present → `destination` must equal `stationName(to)`; a param absent or invalid → that side is not matched (no params at all → every train). The count line counts the **matched** rows;
  - `0` matched → `0 trains` + empty state — "No trains match your search." when a route filter applied, "No trains available." when no search was given;
  - fetch failure, non-2xx, or a malformed payload → **unavailable** (`role="alert"`), never a fabricated `0` or empty list.
- Each row: name + mono number, `source → destination`, departure–arrival times, fare `৳`, seats, and a **Book this train** CTA → `/bookings/new/seats?train=<id>&from=…&to=…&date=…`.
  - The CTA renders only when From, To, and Date are all present and valid — the booking page validates the full journey query (booking.md §2); an incomplete query keeps the row informational.
  - A train with `availableSeats` 0 shows a disabled **Sold out** button instead (same rule as the `/search` results, search.md §4).
- `date` is read for the prefill only — it does **not** filter yet; trains carry no per-date data (date-based availability lands with the schedules endpoint).
- The home search form (`web/components/search-form.tsx`) GETs here carrying `?from=…&to=…&date=…` (station slugs + ISO date, docs/06 §6 URL scheme).
- The params are read **server-side, per field**, via `readSearchPrefill` (`web/lib/search.ts`): a valid station slug fills that station select, a well-formed calendar date fills the date input; an invalid or missing value leaves that field empty (partial submissions still show what was entered). Display-time only — no from≠to or past-date rejection here; execution validates when the search lands.
- The page renders `SearchForm` with `initial={prefill}` and an `h1`; submitting GETs `/search/advanced` again (the URL and the displayed values refresh together) until the search functionality lands.
- Chrome matching `/search`: `SiteHeader`, `<main>` with heading + form, footer.

## 3. Data

Live `GET /api/trains` only — no fixtures, no fabricated rows. The page renders the count line and one result row per **matched** train.

## 4. Authorization

Public — nothing to gate; no role checks. The trains endpoint is public (PM-022), so no cookie forwarding.

## 5. Out of scope (this task)

- Field validation on the form (inactive while the search itself is deferred — the home form's `min`/`required` attributes still render).
- Date-based filtering (trains carry no per-date data), station typeahead, sort, and any search API.
- Changes to the `/search` results page (WF-003) — still reachable from the popular-routes links.

## 6. Test plan (AGENTS 6)

- `web/tests/app/search/advanced.test.tsx` — home page renders the search form with `action="/search/advanced"` (the navigation target) · no/invalid params → the form renders empty · valid `from`/`to`/`date` → the selects and date input show the submitted values (prefill happy path) · a bad value in one field does not hide the other valid fields (per-field validation) · fetched trains → count + result rows (happy path) · `from`/`to` present → only the matching `source`/`destination` rows show and the count is the matched total (route filter) · `from` alone → destination not matched · full query → every row links to `/bookings/new/seats?train=<id>&from=…&to=…&date=…` (Book this train) · sold-out row → disabled **Sold out**, no booking link · incomplete query → rows without a CTA · route with no trains → `0 trains` + "No trains match your search." · no params + empty envelope → `0 trains` + "No trains available." · unreachable API / malformed payload → **unavailable**, never `0` or rows (failure paths).
- Gates: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` in `web/`.
- Manual: home → fill From/To/Date → "Search trains" → only the matching-route trains list with their count; empty route → the no-match empty state; stop the API → results read unavailable.
