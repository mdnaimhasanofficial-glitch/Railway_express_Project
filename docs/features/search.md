# Feature: Search results (`/search`)

Status: approved via the search-results task instruction (2026-12-08). UI only — no backend calls; journey fixtures stand in until a search endpoint exists.

## 1. Goal

Compare trains for an origin/destination/date and pick one (docs/06 §7, WF-003). Scanability first: aligned departure/arrival columns, per-class fare + seat chips, one clear select CTA per row.

## 2. Route contract

- URL built by the homepage form: `/search?from=…&to=…&date=…` (station slugs, `YYYY-MM-DD`).
- `web/lib/search.ts` parses + validates the query server-side: both stations known (`STATIONS`), `from ≠ to`, valid calendar date, not in the past. Any failure → **API error** state (same panel the client uses on load failure).
- Valid query → teal summary band (`h1` route, journey date, "All times Bangladesh Standard Time (UTC+6)") + results region.

## 3. States (required)

| State | Trigger | Rendering |
| --- | --- | --- |
| Loading | request in flight (~400 ms fixture stand-in) | 3 row skeletons + `role="status"` "Checking availability…" |
| Results found | ≥ 1 journey with a seat | bordered list of `<article>` rows; status line announces count, sorted by departure |
| No results | route has no journeys | empty panel: "No trains on {date}" + Change search CTA |
| Sold out | journeys exist, all seats 0 | muted banner (all sold out) above the list; every select `disabled` |
| API error | invalid query (server) or load failure (client) | `role="alert"` panel: "We couldn't load trains" + Try again (client only) + Change search |

## 4. Result row

`<ul>` of `<li><article>`; three columns ≥ md, stacked < md:

1. **Times** — mono dep/arr times with station names, track-line motif + duration between (homepage motif).
2. **Identity** — train name + mono number; class chips (`SNIGDHA` / `S_CHAIR`): class, fare `৳`, seats (`12 seats` / `Sold out`).
3. **Fare + CTA** — lowest fare (`from ৳550`), `Select train` button (`h-11`), descriptive `aria-label` containing the visible label (WCAG 2.5.3). Sold-out train → `disabled`, label "Sold out".

## 5. Data

Fixtures in `web/components/search-results.tsx`: `dhaka>chattogram`, `dhaka>sylhet`, `dhaka>rajshahi` (all sold out), `chattogram>dhaka`. Any other pair → no-results. Fares/seat counts are fixtures — server-computed when the endpoint lands (BR-056).

## 6. Accessibility

docs/06 §14: one `h1`, ordered headings, landmarks, polite `role="status"` for count/loading, `role="alert"` for errors, times as text, chips wrap at 360px, touch targets ≥ 44px, `prefers-reduced-motion` (skeleton pulse disabled), tokens only (light + dark).

## 7. Out of scope

- Filter rail, sort control, `asOf`/refresh (docs/06 §7) — land with the real endpoint.
- `GET /stations`, combobox typeahead — land with the stations endpoint. The session-aware header landed in `session-header.md` (2026-12-09).
- Select navigation target (booking wizard) — CTA is inert until that route exists.

## 8. Test plan (AGENTS 6)

`web/` had no test runner when this shipped; vitest arrived with `session-header` (D4). Gates: `npm run lint`, `npm run typecheck`, `npm run build`. Manual: one URL per state (`from=dhaka&to=chattogram` results · `to=rajshahi` sold out · `from=sylhet&to=rajshahi` empty · bare `/search` error), keyboard order, 360/768/1440px, dark mode, reduced motion.
