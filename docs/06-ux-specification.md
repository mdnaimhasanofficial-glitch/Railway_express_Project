# 06 — UX Specification

Role: senior UI/UX specification for the Railway Ticket Booking System (Frontend: Next.js App Router, TypeScript, Tailwind CSS, shadcn/ui).
Sources: `docs/02-user-roles-and-flows.md` (WF-001…010, PM-*), `docs/03-domain-rules.md` (BR-*, E-*), `docs/05-database-design.md` (fields), `docs/adr/ADR-0004` (client validation is UX only), `docs/adr/ADR-0005` (session in cookie, `/auth/me`), `docs/adr/ADR-0008` (error envelope).
SRS (`docs/01-srs.md`) not yet created → no NFR targets to cite (MQ-040). This is a design specification only — no components are implemented here.

## 1. Design principles & boundaries

1. **The UI is not the security layer.** Every rule is enforced server-side (AGENTS 5); client validation mirrors the API schema for UX only and is never trusted (ADR-0004 §4).
2. **One concept, one name.** UI copy uses the domain vocabulary of doc 03: journey, leg, stop, coach, seat, class, fare, hold, PNR, booking, refund.
3. **Honest availability.** Never show a seat as available without a fresh server response; every availability response shows an `asOf` timestamp (WF-003 F2).
4. **Fail loudly, recover locally.** Every failure path from doc 02 (401/403/404/409/422/429/502/503) has a defined screen state (§4.6). User input is never lost on a recoverable error.
5. **Whole-booking flow is a wizard.** Search → seats → passengers → payment → confirmation is one progressive flow (WF-003/004/005) with a persistent step indicator and resumability (WF-004 A3).
6. **Money is integer minor units** (paisa, BDT **(A)** → MQ-020); never floats; rendered via locale-aware formatting (§4.2).
7. **Passenger-facing status is a projection** of internal state (BR-045): passengers never see `CANCEL_REQUESTED` (§4.1).
8. **shadcn/ui + Tailwind only** (stack constraint); no new component libraries or icon packs beyond the existing stack (AGENTS 7).

## 2. Sitemap

Routes are Next.js App Router paths; `kebab-case` per `docs/README.md` conventions. Audience column = minimum role; server re-checks on every request (AGENTS 5).

| Route | Screen | Audience | Workflow |
| --- | --- | --- | --- |
| `/` | Home / search entry | Guest + all | WF-003 |
| `/search` | Train results | Guest + all (PM-010) | WF-003 |
| `/login` | Login | Guest | WF-002 |
| `/register` | Registration | Guest | WF-001 |
| `/password-reset` | Password reset request | Guest (PM-003) | — (MQ-005) |
| `/account` | Passenger dashboard | Passenger (PM-004) | ROLE-01 |
| `/account/profile` | Profile | Passenger (PM-004/005) | ROLE-01 |
| `/bookings/new/seats` | Seat selection (step 1) | Passenger (PM-011) | WF-004 |
| `/bookings/new/passengers` | Passenger information (step 2) | Passenger (PM-011) | WF-004 |
| `/bookings/new/payment` | Payment (step 3) | Passenger (PM-030) | WF-005 |
| `/bookings` | Booking history | Passenger (PM-012) | ROLE-01 |
| `/bookings/[id]` | Booking detail / status | Owner (PM-012); staff (PM-014) | WF-006 |
| `/bookings/[id]/ticket` | Ticket confirmation | Owner (PM-012) | WF-004 S1→CONFIRMED |
| `/payments/return` | Gateway return / result | Passenger (PM-031) | WF-005 A2, F1–F4 |
| `/admin` | Admin dashboard | Admin (PM-040); Support ops subset **(A)** | WF-008/009 |
| `/admin/trains` | Train management | Admin (PM-020) | WF-008 |
| `/admin/schedules` | Route & journey (schedule) management | Admin (PM-021) | WF-008 |
| `/admin/bookings` | Booking oversight & PNR lookup | Support + Admin (PM-014) | WF-009 |
| `/admin/refunds` | Refund queue & approval | Support (limit) + Admin (PM-016/017/033) | WF-007 |
| `/admin/users` | User & role administration | Admin (PM-007/008/042) | WF-010 |
| `/admin/audit` | Audit log | Admin (PM-041) | WF-008 |

Routing rules:
- Guest access to `/search` is allowed (A1); every write route redirects to `/login?returnTo=…` on 401 and returns the user to the original step after login (WF-002 A2, WF-004 F1).
- Staff-only routes render a 403 state (never a 404-lookalike) when a Passenger opens them (WF-010 F1).
- Unauthorized deep links never disclose whether another user's booking exists (WF-009 F1).

Not in sitemap (explicitly out of scope, see §17): connecting routes (MQ-015), waitlist (MQ-031), rebooking/date change (MQ-030), ticket PDF download, notification center (MQ-001/007).

## 3. Global shell & navigation

**Header (all breakpoints):** logo → `/`; primary nav; account menu.
- **Guest:** Search · Log in · Register.
- **Passenger:** Search · My bookings · Dashboard · account menu (Profile, Log out).
- **Support/Admin:** Ops dashboard · Bookings · Refunds · (Admin: Trains, Schedules, Users, Audit) · account menu showing role badge.
- Role-driven nav is a *convenience*: hidden items reflect the doc 02 matrix; direct navigation is still authorized server-side (AGENTS 5). Missing permission → 403 state.

**Responsive header:** ≥ md: horizontal nav. < md: nav collapses to an accessible menu (shadcn Sheet/dialog pattern) with focus trap, `Escape` to close, focus returned to the trigger.

**Session state:** header session comes only from `POST /auth/me` (ADR-0005 §6); no session data in the client bundle. Session expiry mid-flow → 401 handling (§4.6) keeps wizard state so login can resume it.

**Footer:** minimal — language selector (§15), support contact prompt (referenced by 403/409 states).

## 4. Cross-cutting UI patterns

### 4.1 Status vocabulary (BR-045)

| Internal state | Passenger-facing label | Badge tone (non-color cue in parens) |
| --- | --- | --- |
| `PENDING_PAYMENT` | Payment pending | Warning (clock icon) — shows hold countdown |
| `CONFIRMED` | Confirmed | Success (check icon) |
| `CANCEL_REQUESTED` | Cancellation in progress | Neutral (spinner icon) — staff-only internal label hidden |
| `CANCELLED` | Cancelled | Muted (x icon) |
| `EXPIRED` | Expired | Muted (clock-off icon) |
| `REFUND_PENDING` | Refund in progress | Warning (arrow-circle icon) |
| `REFUNDED` | Refunded | Success (check icon) |
| `PARTIALLY_REFUNDED` | Partially refunded | Warning (half-circle icon) |
| `REFUND_FAILED` | Refund failed — contact support | Danger (alert icon) |

Support/Admin views may show the internal state label (`CANCEL_REQUESTED`) in the detail view (PM-014). Every status badge = **text + icon + color**; color alone never carries meaning (§14).

### 4.2 Money & time formatting

- Money: stored/transported as integer `amountMinor` (paisa); rendered with `Intl.NumberFormat(locale, { style: 'currency', currency: 'BDT' })` → `৳1,300.00`. Never divide by hand in components; never render raw minor units.
- Dated journey times: `serviceDate` is the origin-local date (UTC-midnight anchored) + stop offsets. Render as `Intl.DateTimeFormat` in the **station's local timezone** with an explicit suffix (`06:30 · DHK local`), because cross-timezone interpretation is unresolved (MQ-021). Never render a bare time without stating which station's time it is.
- Dates: locale format via `Intl` (§15); countdown uses `HH:MM:SS` (accessibility: announced only at coarse intervals, §14).

### 4.3 Loading states

- First paint of any data region → **skeleton** matching the final layout (no spinner-only screens); tables/lists → row skeletons; seat grid → seat-shaped skeletons.
- Mutations (create booking, cancel, refund) → submit button `disabled` + inline progress label ("Booking seats…"). Inputs stay filled.
- Search submit → skeleton results + a visible "checking availability" status line.
- Gateway redirect (payment) → dedicated interstitial: "Opening secure payment page…" with the URL also exposed as a normal link (works if redirect is blocked).
- Slow requests (> 5 s) → non-blocking "still working, you can retry" affordance; no fake progress percentages.

### 4.4 Empty states

| Context | Empty state |
| --- | --- |
| Search, no journeys (WF-003 A1) | "No trains on {date}" + next available dates (from API) + edit-search CTA. Never a blank table. Note: connections not offered (MQ-015). |
| Seat selection, no free seats for the OD | "Fully booked for {from}→{to}" + alternate dates + "other classes" hint (BR-022/025: availability is OD-specific) |
| Booking history, none | Illustration-free empty panel + "Search trains" CTA |
| Staff PNR lookup, no match | Generic "No booking found" — no existence hints beyond the generic message (WF-009 F1) |
| Audit/refund filters, no match | "No results for these filters" + "Clear filters" |

### 4.5 Validation states

- **Client checks mirror the API schema for UX only** (ADR-0004 §4): validate on blur and on submit; the server's `422` is always authoritative.
- Error shape from the API: `{ error: { code: 'VALIDATION', fields: [{ name, message }] } }` → map `fields[].name` to inputs (path syntax `passengers[1].name`) → inline message + `aria-invalid` + `aria-describedby`.
- `422 OUTSIDE_SALES_WINDOW` → inline error under the date field including the window bounds; entered date preserved.
- **Never clear the form** on validation failure (WF-001 F2).
- Password: strength meter + explicit requirements shown before submit (WF-001 S1); email format checked inline, duplicate → 409 (§4.6).
- Business-rule confirmations are **dialogs, not field errors**: fare change between search and submit → re-confirm dialog showing old vs new fare, requires explicit confirm (WF-004 F3, E-20/A7).

### 4.6 Error states (API error → UI)

Error envelope: `{ error: { code, message, fields?, requestId } }` (ADR-0008). Show `message` (display-safe); log/`details` show `requestId` for support escalation. Never render a stack or raw payload.

| HTTP / code | UI behavior |
| --- | --- |
| 401 `UNAUTHENTICATED` | Redirect to `/login?returnTo=…`; preserve wizard state (WF-002 A2) |
| 401 `SESSION_EXPIRED` | Same, with "Your session expired" toast |
| 403 `ACCOUNT_SUSPENDED` / `FORBIDDEN` | Full-page 403 with support-contact prompt (WF-002 F2); nav still renders |
| 403 `REFUND_LIMIT_EXCEEDED` | Inline error in refund dialog: "Exceeds your limit — escalate to an Admin" + audit note (WF-007 F1) |
| 404 `*_NOT_FOUND` | 404 page; on booking detail → link back to history |
| 409 `SEAT_TAKEN` | Return to seat selection with **fresh availability** (API error may carry alternatives); keep other selected seats, offer to accept partial selection or re-pick (WF-004 F2/A1, E-19/E-07) |
| 409 `HOLD_EXPIRED` | "Your hold expired — seats were released" + CTA to re-run search; clear stale countdown (WF-004 A2) |
| 409 `DUPLICATE_IDEMPOTENCY_KEY` | Re-submit with a **new** key after showing "possible duplicate" confirm (BR-035/E-08) |
| 409 `INVALID_STATE_TRANSITION` | Booking detail: show current status + allowed actions only; message from API (BR-040) |
| 409 `CANCEL_WINDOW_CLOSED` | Cancel dialog: reason + "refund policy applies" (WF-006 N, MQ-003) |
| 409 `FARE_CHANGED` / fare re-confirm dialog | Show new fare, require re-confirm (E-20) |
| 409 `EMAIL_ALREADY_REGISTERED` | Inline under email field (WF-001 F1) |
| 409 `VERSION_CONFLICT` (admin edit) | "This record changed — reloading latest version", no silent overwrite (WF-008 F3) |
| 422 `VALIDATION` | §4.5 |
| 429 `RATE_LIMITED` | Show `retryAfter` countdown on the action; disable resubmit until elapsed; audit-visible server-side (WF-002 F3) |
| 502 `GATEWAY_UNAVAILABLE` | Payment page: "Payment service unavailable — try again"; booking stays `PENDING_PAYMENT`, countdown keeps running (WF-005) |
| 503 `DB_UNAVAILABLE` | Full-page "Something went wrong — no changes were made" + retry; no partial state (WF-001 F3) |
| Network/timeout | Non-blocking retry banner; preserve all input |

### 4.7 Pagination

List endpoints are cursor-paginated (`limit` 1–100, `cursor`, response `pagination: { limit, nextCursor, hasMore }`).
- UI pattern: **"Load more" button** (not infinite scroll) + visible count ("Showing 20 of …") so keyboard/screen-reader users can reach every row.
- Loading more → button spinner; appended rows announced via `aria-live="polite"`.
- Filter change resets to page 1 and moves focus to the results heading.

### 4.8 Toasts & announcements

- Toasts (shadcn) for: login/logout, profile saved, booking cancelled, refund submitted, role changed. Never for validation errors (inline) or destructive failures (inline + alert).
- `aria-live="polite"` status region on: search results count, seat availability refresh, booking creation outcome.
- Assertive (`role="alert"`) only for blocking errors (payment failed, seat conflict dialog).

### 4.9 Idempotency & double-submit

- A client-generated `Idempotency-Key` is created **per logical submission** (button press intent), reused across automatic retries of that same submission, and rotated after a confirmed failure (BR-035, ADR-0006 §4).
- Applies to: create booking, initiate payment. Prevents the double-click from ever producing two bookings (E-08).
- During a pending mutation the submit control is disabled — the key, not the disabled state, is the real guarantee.

## 5. Passenger dashboard — `/account`

**Purpose:** ROLE-01 home: resume what matters now (PM-004).

**Layout:** single column, max-width container.
1. **Needs-action card** (highest priority, if present): booking in `PENDING_PAYMENT` → PNR, fare, **hold countdown** (from `holdExpiresAt`, default 10 min **(A)** → MQ-008), "Pay now" → resumes payment step (WF-004 A3). Payment `UNKNOWN` → "We are verifying your payment — don't pay again" + support contact (WF-005 F4).
2. **Upcoming journeys:** next confirmed booking as a compact ticket card (PNR, from→to, date/time with station-local suffix, coach/seat, status badge) + View ticket / Cancel actions (PM-012/013).
3. **Recent activity:** last 5 bookings with status badges → "View all" (`/bookings`).
4. **Profile completeness:** name/email with "Edit" → `/account/profile`.

**States:** skeleton cards (loading); "No trips yet — search trains" empty state; session-expired → return with wizard preserved.

**A11y:** countdown announced at start, 5 min, 1 min, 0 (not every second); needs-action card first in DOM order and focusable on load.
**Traceability:** ROLE-01, PM-004, WF-004 A3, BR-032.

## 6. Train search interface — `/` and `/search` (input)

**Purpose:** origin, destination, date (+ filters) → results (WF-003 S1).

**Layout:** hero + search card on `/`; sticky compact search bar at top of `/results` (values editable in place).
- Fields: **From** station, **To** station (combobox with typeahead over `/stations`), **Date** (date picker), optional **Class** select, optional departure time-window filter (WF-003 S1).
- Swap button between From/To with accessible label "Swap origin and destination".
- Submit → `/search?from=…&to=…&date=…` (shareable, back/forward-safe).

**Validation states (inline):**
- Both required → 422 `VALIDATION` mapped to fields; client mirrors for instant feedback.
- Unknown station → field error (server 422, WF-003 F1).
- From = To → inline "Origin and destination must differ".
- Date outside sales window → inline with window bounds (422 `OUTSIDE_SALES_WINDOW`, WF-003 A2; bounds may be unknown until a journey exists → generic "date out of range" message with min/max if provided).

**Loading:** combobox shows skeleton list rows; submit swaps to skeleton results (§4.3).
**Empty:** see §4.4 (no trains + next available dates).
**A11y:** combobox = ARIA combobox pattern with `aria-expanded`/`aria-activedescendant`; date picker keyboard-operable; swap button announces the new value; results region is the live region.
**Traceability:** PM-010, WF-003, A1 (guest search).

## 7. Train results — `/search`

**Purpose:** compare journeys for the OD; choose one (WF-003).

**Layout:** filter rail (left ≥ lg; collapsible bottom sheet < lg) + results list (full width < md).
- **Result card:** train name/number · dep/arr times with station-local suffix and stop codes · duration · per-class chips: class name, fare (`amountMinor` formatted), seats-available count · select action.
- `asOf` timestamp rendered above the list: "Availability as of 14:03" (WF-003 F2) + a refresh control.
- Sort: departure time (default). Filters: class, time window. Connections explicitly absent (MQ-015).

**States:**
- Loading: 3–4 card skeletons matching final height (no layout shift).
- Empty: §4.4 with next available dates (WF-003 A1).
- Stale data (> 60 s since `asOf`): subtle "refreshing…" affordance; never present sold-out as available (WF-003 F2).
- Error: §4.6 table; search inputs preserved.

**A11y:** results as `<ul>` of `<article>` cards; each card's select is one clear link/button with a descriptive label ("Select Dhaka to Chittagong, 15 Jan, SNIGDHA, ৳650"); count announced in live region; times exposed as text, not images.
**Responsive:** cards stack; class chips wrap to 2 rows; filter sheet is a dialog with focus trap.
**Traceability:** PM-010, WF-003 S1/A1/F2, BR-056 (fare shown is server-computed).

## 8. Seat selection — `/bookings/new/seats` (wizard step 1)

**Purpose:** pick class + specific seats for the chosen OD (WF-004 S1).

**Layout:**
1. **Journey summary bar** (sticky): train, date, from→to, selected class, fare running total.
2. **Class tabs** (one tab per class offered by the journey).
3. **Coach selector:** coach codes as tabs/chips; each shows `n free` for this OD.
4. **Seat map:** grid per coach laid out in seat-number order (window/aisle/middle encoded by the grid, per doc 05 `type: WINDOW|AISLE|MIDDLE`); **availability is OD-specific** — a seat may be shown "free for this segment only" (BR-022/025), so labels state the OD: "Free {from}→{to}".
5. **Legend:** Available · Selected · Occupied · Unavailable for this segment — each with text + shape/color (§14).
6. **Selection tray** (sticky bottom): chosen seats, count vs passenger cap, fare total, **Continue** (enabled only when ≥1 seat).

**States:**
- Loading: skeleton seat grid per coach; coach tabs disabled until loaded.
- No availability for OD: empty state (§4.4) + alternate dates + other classes.
- **Conflict on submit (409 `SEAT_TAKEN`)**: dialog "Someone just took {seat}" with fresh availability already loaded in the background; keep other selections; user accepts partial selection or re-picks (WF-004 A1/F2, E-07/E-19).
- Fare re-confirm dialog if fare changed since results (§4.5).
- Hold created → move to step 2 and start displaying the hold countdown (status bar).

**A11y (critical path):**
- Seat map = grid pattern (`role="grid"`, rows/cells) with **roving tabindex**; arrow keys move, `Enter`/`Space` toggles selection; `aria-label` per seat: "Seat B12, window, free, selected".
- Occupied seats are focusable but `aria-disabled` with reason (screen-reader users must be able to perceive them).
- Selection changes and conflict dialogs are announced (`aria-live` / `role="alert"`).
- ≥ 44×44 px touch targets; pinch-zoom to 200% must not break the grid (§14).
- If seats are auto-assigned instead of chosen (BR-031 deterministic choice), the server-chosen seat is announced after creation — but this UI always offers explicit choice first.

**Traceability:** PM-011, WF-004 S1/F2, BR-022/023/025/030/036, doc 05 §5.3 (advisory read is UX only).
**Boundary note:** seat availability shown here is advisory; the server's unique leg index is the authority (ADR-0003) — hence every conflict path returns to a fresh grid, never a client-side "trust me".

## 9. Passenger information form — `/bookings/new/passengers` (wizard step 2)

**Purpose:** capture one passenger record per selected seat (doc 05 `passengers[]`).

**Layout:** one card per selected seat, numbered, in seat order; each card: seat badge (`B12 · Window`), fields **Full name**, **Age**, **NID/ID number**, (optional) phone.
- Above cards: capacity note "1 booking · N passengers · all-or-nothing" (BR-036).
- Sticky footer: fare summary + Back + **Continue to payment**.

**Validation states:**
- Required: name, age. Age: integer 0–120. `nid`: optional by default — required only if policy demands identity for support verification (MQ-012 open); placeholder/hint states this.
- Field-level messages from 422 mapping (`passengers[1].name` → card 2), `aria-invalid` + focus to first error + error summary listing all failures (link to each field).
- Server invariant `passengers.length == seats.length` is structural here (form cannot submit otherwise); if the server still rejects → 422 with a resolvable message (e.g. "Passenger 3 has no seat").
- Duplicate-seat selection impossible (seat chosen once).

**Loading:** skeleton cards; **error:** inputs preserved; **session expiry:** resume here after login (WF-002 A2).
**A11y:** each field has a visible `<label>` (never placeholder-only); grouped per passenger with `<fieldset>`/`<legend>` ("Passenger 2 · seat B12"); date/number inputs use correct `inputmode`/`type`.
**Traceability:** PM-011, WF-004, doc 05 §3.6 validation, BR-036.

## 10. Payment interface — `/bookings/new/payment` + `/payments/return` (wizard step 3)

**Purpose:** pay via SSLCommerz gateway and reach `CONFIRMED` (WF-005, PM-030).

**Layout:**
1. **Order summary:** PNR, journey (from→to, date), passengers (names, coach/seat), fare breakdown, **hold countdown** (prominent, ticking from `holdExpiresAt`).
2. **Pay button** → `POST /bookings/{id}/pay` (with `Idempotency-Key`) → redirect to the gateway. Button disabled while pending; countdown states "Under 1 min — the seat hold may expire".
3. **Gateway interstitial** (§4.3) with fallback link.
4. **Return handling** at `/payments/return`: never trust client-reported status — the page calls the API, which re-validates server-side (BR-050); page shows "Verifying payment…" until the API returns a terminal state (WF-005 A2: back-click re-validation, no double charge).

**Result states (server-derived):**
- `VERIFIED_SUCCESS` → auto-advance to ticket confirmation (§11) with success announcement.
- `VERIFIED_FAILED` (declined, WF-005 F1) → error panel: "Payment wasn't completed" + **Retry payment** (new gateway session) + "Back to booking"; booking stays `PENDING_PAYMENT`, countdown continues.
- `CANCELLED_BY_PAYER` (F2) → neutral panel: "You cancelled at the bank" + Resume payment; countdown continues.
- Hold expired during payment / late IPN (F3, BR-052) → "Your hold expired while paying — we're verifying the transaction; don't pay again" + support path (never a re-pay button).
- `UNKNOWN` (F4) → "Payment verification in progress — don't retry" + `requestId` + support contact; booking shown as locked.
- `AMOUNT_MISMATCH` (A3/BR-054) → "Amount mismatch — flagged for review" + support contact.
- 502 `GATEWAY_UNAVAILABLE` → §4.6 retry panel.

**A11y:** countdown announced at 5 min / 1 min / 0 only; return page status is a `role="alert"` on terminal failure and `aria-live="polite"` while verifying; the pay action is reachable and activatable by keyboard without the countdown reflowing layout (reserve height).
**Security UX:** card data never appears in this app (PM-032) — the UI states "You'll pay on SSLCommerz's secure page"; no PAN/OTP fields ever exist in our DOM.
**Traceability:** PM-030/031, WF-005 S1/A1–A3/F1–F5, BR-050–056, ADR-0007.

## 11. Ticket confirmation — `/bookings/[id]/ticket`

**Purpose:** show the issued ticket after `CONFIRMED` (WF-004 P → CONFIRMED).

**Layout:** ticket card (print/share-friendly, max-width):
- **PNR** (prominent, selectable text), status badge `Confirmed`.
- Journey: train name/number, date, full stop list with times (station-local + offset), from→to highlighted.
- Passenger rows: name, age, coach/seat, fare.
- Total fare + payment reference (`gatewayTxnId`, masked per PM-032 rules — no card data ever).
- Actions: **View booking**, **Cancel booking** (if within window, PM-013), **Back to dashboard**.

**States:**
- Loading: ticket skeleton; booking still `PENDING_PAYMENT` when arriving directly → redirect to payment step with countdown; `EXPIRED` → expired panel + re-search CTA.
- Failure during creation → never reach this screen (§4.6 handles it at step 1).

**A11y:** document-like semantic heading order (h1 PNR/booking, h2 sections); complete information present as text (no image-only ticket); `title` announces "Booking confirmed, PNR …".
**Traceability:** PM-012, WF-004 S1 (PNR issued), BR-041.

## 12. Booking history — `/bookings`

**Purpose:** list and manage own bookings (PM-012/013), resume payment, track refunds.

**Layout:** filter chips by status (All / Payment pending / Confirmed / Cancelled / Refunded) + **Load more** pagination (§4.7).
- Row/card: PNR · from→to · date/time · status badge (§4.1) · fare · **primary action by state:**
  - `PENDING_PAYMENT` → "Pay now" (resume, WF-004 A3) + countdown
  - `CONFIRMED` → "View ticket" + "Cancel"
  - `CANCELLING` → "Cancellation in progress" (no cancel action, BR-043)
  - `REFUND_PENDING` → "Refund in progress"
  - `REFUND_FAILED` → "Contact support" (§4.1)
- Detail route `/bookings/[id]`: full record + passengers + refund history (`/bookings/{id}/refunds`) + action panel.

**States:** loading row skeletons; empty state (§4.4); cancel flow: confirmation dialog (reason field, required for staff-initiated per PM-015) → success toast + status update in place; cancel errors per §4.6 (`INVALID_STATE_TRANSITION`, `CANCEL_WINDOW_CLOSED`, departed → 409 with support contact).
**A11y:** table variant uses `<th scope>`; status never color-only; after cancel, focus moves to the updated status with announcement.
**Traceability:** PM-012/013/014, WF-006, BR-040/043/045.

## 13. Admin dashboard — `/admin`

**Purpose:** operations home for Admin (PM-040 full) and Support (ops subset **(A)**, A6).

**Layout:** left nav (≥ lg) / drawer (< lg) — Dashboard, Trains, Schedules, Bookings, Refunds, Users (Admin), Audit (Admin).
- **Dashboard widgets (role-filtered):**
  - Trips today: departures + sales status (journey `status`), quick link to schedule mgmt (WF-008).
  - **Payment exceptions:** `UNKNOWN` / `AMOUNT_MISMATCH` payments needing reconciliation — count + list (WF-005 F4, BR-055, PM-014).
  - **Refund queue:** `REFUND_PENDING` / `REFUND_FAILED` with age (WF-007 A2; PM-040).
  - **Expiring holds:** `PENDING_PAYMENT` bookings nearing `holdExpiresAt` (BR-033).
  - Ops subset for Support = widgets 1–4 only, no config/user admin (PM-040 condition).
- **Booking oversight** (`/admin/bookings`): search by PNR/email/phone (WF-009 S1), masked payment view (PM-032 — PAN/expiry never rendered), actions: assist cancel (PM-015 + reason + audit), assist refund (PM-016 within limit → 403 `REFUND_LIMIT_EXCEEDED` escalate), identity verification gate before disclosure (A8, MQ-012).
- **Refunds** (`/admin/refunds`): queue with amount, reason, actor, attempts; Approve (Admin, PM-017), partial-refund entry with amount + reason; over-capture attempt rejected client-side *and* server-side (BR-065); duplicate submit returns existing record idempotently (BR-066).
- **Trains / Schedules** (`/admin/trains`, `/admin/schedules`): tables + create/edit forms (coach layout editor, route stop editor with dense `seq` and monotonic times per BR-002/003), publish action, trip cancel action. Editing a schedule with sold seats → impact-report dialog requiring explicit confirm; capacity below sold count blocked (A1, MQ-018). Concurrent edit conflict → 409 `VERSION_CONFLICT` reload prompt (WF-008 F3).
- **Users** (`/admin/users`): paginated list (role/status filters), create Support/Admin account, assign role, suspend (reason + confirm; sessions revoked server-side). Last-admin self-demotion blocked → 409 with explanation (A9, MQ-014).
- **Audit** (`/admin/audit`): append-only table (actor, action, target, reason, requestId, time) + filters (target type/id, actor, date range), paginated.

**States:** every widget: skeleton → data, or "unavailable" inline (503 → widget-level retry, never blank dashboard); tables: empty-filtered state; destructive actions always confirm + reason, then toast + audit entry visible in the action's success message.
**A11y:** dashboard widgets are a `<section>` list with headings; tables keyboard-navigable; dialogs trap focus; status changes announced; no hover-only affordances.
**Traceability:** PM-040/041/042/043, PM-006/007/008/014/015/016/017, PM-020/021, PM-032/033, WF-007/008/009/010.

## 14. Accessibility requirements

- **Target: WCAG 2.1 AA** for every screen above.
- **Keyboard:** all actions reachable and operable without a pointer; visible focus ring (≥ 3:1 contrast) everywhere; skip-to-content link in the shell; no keyboard traps except intentional modal focus traps (Escape closes, focus returns to trigger).
- **Seat grid:** grid pattern + roving tabindex + arrow/`Enter`/`Space` keys (§8) — the highest-risk component; covered by tests.
- **Forms:** visible labels, programmatic association, `aria-invalid` + `aria-describedby` on errors, error summary with links to fields, required fields indicated in text (not `*` alone).
- **Live regions:** polite for results/availability/counts; assertive only for blocking failures (§4.8); countdown announces at coarse milestones only (no per-second announcements).
- **Color:** never the only signal — status badges pair text + icon + color (§4.1); text contrast ≥ 4.5:1, UI components ≥ 3:1.
- **Motion:** respect `prefers-reduced-motion` (no auto-carousels; transitions become instant).
- **Structure:** one `<h1>` per page, ordered headings, landmarks (`header`/`nav`/`main`/`footer`), tables with captions/`th scope`, lists for result sets.
- **Zoom/responsive:** usable at 200% zoom and 320 px width without loss of function; touch targets ≥ 44×44 px.
- **Announcements:** page title changes per route (Next.js metadata) so route changes are perceivable.
- **Testing obligation:** keyboard-only pass, screen-reader spot check (results, seat map, payment return), and automated axe checks per feature (AGENTS 6 extends to UI tests under `tests/`).

## 15. Localization requirements

- **All user-visible strings externalized** (no literals in components); string IDs stable and namespaced per feature (`booking.cancel.cta`, `search.empty.title`).
- **Language:** English is the shipped baseline; Bangla is the intended second locale pending **MQ-020** (locale/currency approval) — the switcher in the footer ships disabled-labeled until approved. RTL is out of scope (no approved RTL locale).
- **Formatting via `Intl`:** dates, times, numbers, currency per active locale; money always from `amountMinor` through `Intl.NumberFormat` (§4.2).
- **Pluralization & grammar** via `Intl.PluralRules`/ICU-style messages — never string concatenation ("1 seat" vs "2 seats").
- **Dates & timezones:** all timestamps are UTC; journey times display in the relevant **station-local** time with an explicit label; the date shown is the origin-local service date (MQ-021 policy open — this labeling is required until resolved).
- **Locale-sensitive content** (station names, train names) is stored data, not translated strings; only UI chrome is translated.
- **No hardcoded dates in error copy** — window bounds (e.g. sales window, cancellation cutoff) come from the API and are formatted per locale.
- **Accessibility copy is localized too:** every `aria-label`, live-region message, and alt text uses the same message catalog.
- **Locale persists** (cookie/localStorage) and does not require re-login; API stays language-neutral (JSON + codes) — localization is a presentation concern.

## 16. Responsive behavior summary

Breakpoints = Tailwind defaults: `sm 640`, `md 768`, `lg 1024`, `xl 1280`.

| Area | < md (mobile) | md–lg (tablet) | ≥ lg (desktop) |
| --- | --- | --- | --- |
| Shell | Collapsible nav menu (dialog), single column | Horizontal nav | Horizontal nav, full footer |
| Search | Stacked fields, full-screen date sheet | 2-col card | Inline card, swap button |
| Results | Full-width cards, filters in bottom sheet | Cards + collapsible filter rail | Cards + left filter rail |
| Seat map | Horizontal scroll per coach, larger hit targets, legend above | Full grid | Full grid + tray on right |
| Passenger form | Stacked cards, sticky footer | 2-up cards | Cards + sticky summary rail |
| Payment | Summary collapsed above pay action | Split summary/button | Two-column summary + pay panel |
| Ticket | Full-width card | Centered card | Centered card, print-friendly widths |
| Admin | Drawer nav, widget cards stacked, tables → labeled stacked rows (no h-scroll tables) | Nav rail + 2-col widgets | Left nav + grid widgets, full tables |

General: no horizontal page scrolling at any breakpoint; sticky elements (summary/tray/footer) must not cover focused content; layout reserved before data arrives (§4.3 — no cumulative layout shift).

## 17. Out of scope & open items

**Explicitly not designed** (unapproved in docs/02/03): connecting/interline itineraries (MQ-015), waitlist (MQ-031), rebook/date change (MQ-030), per-passenger/segment cancellation (MQ-029), bulk cancel of a cancelled trip's bookings (MQ-019), alternate refund methods (MQ-017), ticket PDF/QR, in-app notification center (MQ-001/007).

**Design blocked on open requirements:** MQ-003 cancellation/refund policy copy & tiers · MQ-005 password-reset ownership flow · MQ-008 hold-TTL value (countdown thresholds marked **(A)** 10 min) · MQ-012 identity-verification UI (A8) · MQ-013 MFA screens for staff · MQ-014 suspend approval flow (A10) · MQ-016 sales-window copy · MQ-018 capacity-change impact UI · MQ-020 locale/currency set · MQ-021 timezone labeling · MQ-024 class naming · MQ-040 NFR targets (affects perceived-performance budgets, not yet measurable).

**Traceability of screens:** every section above cites its WF/PM/BR sources; a screen may only be built once its feature doc exists under `docs/features/` (AGENTS 1).
