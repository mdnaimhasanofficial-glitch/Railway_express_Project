# Feature: Homepage (`/`)

Status: approved via the homepage task instruction (2026-12-08). UI only — no backend calls, no fake data services. 2026-12-09: the search CTA navigates to the `/search/advanced` stub (see `search-advanced.md`).

## 1. Goal

First screen for guests (A1, PM-010, WF-003 S1): search trains by origin/destination/date, preview upcoming departures, browse popular routes, and see trust/service signals. Distinctive Bangladesh-railway departure-board identity using the approved palette.

## 2. Approved tokens (applied in `web/app/globals.css`)

| Token | Hex | Role |
| --- | --- | --- |
| Deep teal | `#073B3A` | Hero/board surface, primary |
| Teal | `#0D7770` | Interactive accent, links, focus ring |
| Gold | `#D6A84B` | Accent, status/eyebrow highlights |
| Paper | `#F3F6F2` | Page background, text on dark |
| Ink | `#172B35` | Foreground text, dark surfaces |

Mapped onto existing shadcn semantic vars (`--primary`, `--background`, `--foreground`, `--ring`, …) for both light and dark; `--radius` unchanged. No new dependencies.

## 3. Sections (top → bottom)

1. **Hero (deep teal, departure-board motif):** headline + subcopy; search form; board strip of upcoming Dhaka departures rendered as mono uppercase rows (real schedules: Parabat 709, Sonar Bangla 787, Jayantika 718, Silkcity 753, Dhumketu 769).
2. **Search form** (client component, `web/components/search-form.tsx`): From/To selects with the four real stations (Dhaka, Chattogram, Sylhet, Rajshahi), journey date, swap button, "Search trains" CTA.
3. **Popular routes:** three route strips (Dhaka⇄Chattogram, Dhaka⇄Sylhet, Dhaka⇄Rajshahi) — list rows with a track-line motif, not cards.
4. **Trust & service:** SSLCommerz payments, e-ticket with PNR, seat selection, honest availability — icon + text strip.

## 4. Search form contract (mirrors docs/06 §6)

- Submit → `/search/advanced?from=…&to=…&date=…` (native GET form; shareable, back/forward-safe) — the detailed-search page (`search-advanced.md`), which prefills its own form from these params. Was `/search?…` until 2026-12-09.
- Values: station slugs (`dhaka`, `chattogram`, `sylhet`, `rajshahi`) — station code scheme is open (MQ-022), so no invented codes.
- Swap: `aria-label="Swap origin and destination"`; polite live region announces new origin/destination (docs/06 §6 a11y).
- Validation (inline, client) — **inactive since 2026-12-09**, deferred with the detailed search (`search-advanced.md`): both required; From ≠ To → "Origin and destination must differ"; date not in the past. `aria-invalid` + `aria-describedby`, error summary with links to fields (docs/06 §14), focus first invalid field. Input values preserved on error.

## 5. Accessibility

WCAG 2.1 AA (docs/06 §14): visible labels, one `h1`, ordered headings, landmarks (`header`/`main`/`footer`), board as `<table>` with `caption` + `th scope`, touch targets ≥ 44px, focus ring ≥ 3:1, `prefers-reduced-motion` respected, usable 360–1440px (docs/06 §16).

## 6. Out of scope

- Combobox typeahead over `/stations` — homepage uses native `<select>` with the four stations; typeahead lands with the search feature.
- `/search/advanced` functionality — the route exists as an empty stub; the detailed form, validation, and results land there (`search-advanced.md`).
- `/search` results page, `/stations` API — each landed as its own feature. The header is session-aware now (account menu, sign-out): see `session-header.md`; this feature shipped the guest shell (wordmark + the Sign in button added with auth step 2).
- Money formatting, availability/`asOf` (BR-056) — fares and seat counts are server data.

## 7. Test plan (AGENTS 6)

`web/` had no test runner when this shipped; vitest arrived with `session-header` (D4), so its tests cover the header only — homepage gates stay `npm run lint`, `npm run typecheck`, `npm run build`. Manual checks: swap announces values, validation messages keyboard-reachable, form submits to `/search/advanced`, layout at 360/768/1440px, dark mode, reduced motion.
