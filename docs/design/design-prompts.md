# Railway Express — Design Prompts (step by step)

Run these in order, one step per session. Each block is self-contained: paste it as the prompt, supply the listed inputs, expect the listed deliverable. Do not start step N+1 until step N's acceptance check passes.

**Context pack (read once, at step 1, then cite — never re-read whole docs):**

- `docs/product.md` — features, workflows, screens, phases
- `docs/02-user-roles-and-flows.md` — roles (§1), permission catalog (§2), booking states (§4), WF-001…010 (§5)
- `docs/06-ux-specification.md` — design principles (§1), sitemap (§2), global shell (§3), UI patterns (§4)
- `docs/03-domain-rules.md` — seat overlap rule (§5), booking states (§7), payments (§8), cancellation (§9)

For steps 2–3, load the `frontend-design` skill.

---

## Step 1 — Design brief

**Prompt**

> We are designing Railway Express, a Bangladesh railway ticket booking web app. The primary job is: a passenger finds a train between two stations on a date, picks seats, pays, and holds a ticket with a PNR. Secondary jobs: manage/cancel an existing booking, and staff administering trains and schedules.
>
> Read `docs/product.md` and `docs/06-ux-specification.md` §1–§2. Then write a one-page design brief: who the audience is (guest, passenger, support, admin), what the product's subject matter actually is (railway inventory, seat maps, station codes, departure boards, PNR), the primary job, and three constraints that will shape visual choices. Propose the subject, the audience, and the primary job back to me for confirmation before designing anything.

**Inputs:** `docs/product.md`, `docs/06-ux-specification.md` §1–§2
**Deliverable:** one-page brief, confirmed by the user
**Check:** brief names real domain artifacts (stations, seat maps, PNR, departure times) — not generic "travel app" language

---

## Step 2 — Design plan (tokens)

**Prompt**

> Load the `frontend-design` skill and follow its two-pass process. Using the confirmed brief from step 1, produce the design plan only — no code:
>
> - **Color:** 4–6 named hex values for the core base palette, plus semantic roles (success for a confirmed seat, warning for a hold timer, danger for cancellation).
> - **Type:** one or two typefaces with their roles, a type scale, and weights. Money, times, seat numbers, and PNR must be legible at a glance — say which face carries them.
> - **Layout:** one-sentence prose descriptions plus ASCII wireframes for the shell and one booking screen. State whether content is left-aligned or centered and why.
> - **Principles:** what makes this page unmistakably this product rather than any other booking site.
>
> Ground every choice in the subject matter — railway timetables, station signage, ticket stubs, seat maps. Do not default to a cream background with a terracotta accent, a near-black page with one acid accent, or identical rounded cards with soft shadows.

**Inputs:** confirmed brief from step 1
**Deliverable:** palette, type, layout wireframes, principles
**Check:** palette and type are named and justified by the railway subject, not by habit

---

## Step 3 — Plan critique

**Prompt**

> Review the step-2 design plan against the `frontend-design` skill's list of generated-design tells: single-word accent in headlines, ALL-CAPS labels above content, middle-dot meta strings, `WORD — fragment` labels, numbered markers on non-sequences, monospace for small labels, `→` appended to links.
>
> For each tell, state whether the plan uses it, and if so, what replaces it. Then state the one place the plan spends its boldness and confirm everything else stays quiet. Return the revised plan.

**Inputs:** step 2 plan
**Deliverable:** revised plan with a written "what I changed and why" list
**Check:** exactly one bold element named; no tell survives without justification

---

## Step 4 — Global shell and status vocabulary

**Prompt**

> Build the design system layer only, no feature screens.
>
> Following `docs/06-ux-specification.md` §3 (global shell & navigation) and §4 (cross-cutting UI patterns), design:
> - the app shell: header, navigation for guest vs passenger vs staff, footer
> - the status vocabulary from §4.1 — one visual treatment per booking status, no synonyms
> - loading, empty, validation, and error states from §4.3–§4.6
> - toasts/announcements (§4.8) and pagination (§4.7)
> - money and time formatting (§4.2) — show real Bangladesh taka values and departure times
>
> Return components with their states, and a table mapping each booking status to its label, color, and where it appears.

**Inputs:** `docs/06-ux-specification.md` §3–§4, `docs/02-user-roles-and-flows.md` §4
**Deliverable:** shell design + status/state component set
**Check:** every booking status has exactly one label and one treatment; no state uses a vague message

---

## Step 5 — Home / search entry

**Prompt**

> Design `/` — the home screen and search entry point (WF-003, guest-accessible).
>
> Open with the most characteristic thing in this subject's world. A rail booking product's characteristic object is a departure: a time, a train name, a platform or coach count, a route between two named stations. Use that as the hero, not a stock photo of a train and not a headline with one highlighted word.
>
> The search form needs origin, destination, date, and a search action — the primary job of the whole product must be reachable in one glance. Use real Bangladeshi station names as placeholder content (e.g. Dhaka, Chattogram, Sylhet, Rajshahi) and a real date.
>
> Return the desktop and mobile layouts and the form's validation states.

**Inputs:** step 4 components, `docs/06-ux-specification.md` §2
**Deliverable:** `/` desktop + mobile, search form with validation states
**Check:** search is the first actionable element; placeholder content is real, not "Lorem"

---

## Step 6 — Search results

**Prompt**

> Design `/search` — train results for an origin→destination→date query (WF-003).
>
> The list must communicate honestly: departure and arrival time, duration, train name, and availability computed from `docs/03-domain-rules.md` §5.3. An unavailable or sold-out journey is a first-class state, not a greyed-out card.
>
> Design three states: results loading, results found, no journey published for that date. The empty state is an invitation to act — suggest a different date or route, do not apologize.
>
> Return the result row anatomy, both alternates, and how availability is expressed in words (status vocabulary from step 4).

**Inputs:** step 4, `docs/03-domain-rules.md` §5, `docs/06-ux-specification.md` §4.4
**Deliverable:** results list anatomy + 3 states
**Check:** availability is never color-only; empty state proposes a next action

---

## Step 7 — Booking wizard

**Prompt**

> Design the three-step booking wizard (WF-004, passenger-only):
> 1. `/bookings/new/seats` — seat selection
> 2. `/bookings/new/passengers` — passenger information
> 3. `/bookings/new/payment` — payment
>
> Seat selection is the hardest screen: show coach layout, seat classes, which seats are taken, which are held, and a running total. Held seats expire (`docs/05-database-design.md` §6) — show the remaining hold time as a countdown that explains itself on expiry.
>
> Passenger step: fields a real rail ticket needs, per-passenger errors that point at the exact field, and no invented personal data.
>
> Return all three screens at desktop and mobile, plus the step indicator showing current position and which steps are reachable.

**Inputs:** step 4–6, `docs/03-domain-rules.md` §5–§7, `docs/06-ux-specification.md` §4.9
**Deliverable:** 3 screens × 2 breakpoints, hold-timer treatment
**Check:** seat map is operable by keyboard; expired hold explains what to do next

---

## Step 8 — Payment and return states

**Prompt**

> Design the payment step and gateway return (WF-005, SSLCommerz).
>
> The payment screen states the exact amount before redirect. The return route `/payments/return` has four outcomes (doc 06 §4.6 API-error mapping): paid, failed, pending/unknown, and cancelled by user. Each needs its own screen and its own next action — "Try payment again", "View booking", "Check status".
>
> Duplicate-submit protection is visible: from `docs/06-ux-specification.md` §4.9, the pay button locks on first press and the UI never shows a second charge.
>
> Return: the four outcome screens, the button label for each, and the idempotent-button treatment.

**Inputs:** step 7, `docs/06-ux-specification.md` §4.6, §4.9, `docs/03-domain-rules.md` §8
**Deliverable:** 4 return screens + pay-button states
**Check:** every outcome names a specific next action; no "Something went wrong"

---

## Step 9 — Booking detail, ticket, history

**Prompt**

> Design the post-booking surfaces: `/bookings` (history), `/bookings/[id]` (detail/status), `/bookings/[id]/ticket` (confirmation), plus cancellation entry (WF-006) and the refund status a passenger sees (WF-007).
>
> The ticket is the memorable element of this product — it is the one place to spend boldness. It should read like a ticket stub: PNR, train, coach, seats, passengers, departure date and time, and status. Everything around it stays quiet.
>
> Cancellation must show the policy window from `docs/03-domain-rules.md` §9 and the refund amount before the user confirms. Staff-only booking views render a 403 state, never a 404 lookalike (doc 06 §2).
>
> Return the ticket, detail, history list, and the cancel-confirmation dialog.

**Inputs:** step 4, `docs/03-domain-rules.md` §7, §9, `docs/06-ux-specification.md` §2
**Deliverable:** ticket, detail, history, cancel dialog
**Check:** ticket contains every field a passenger needs to board; cancel dialog states refund before confirmation

---

## Step 10 — Auth and account

**Prompt**

> Design `/login`, `/register`, `/password-reset`, `/account`, `/account/profile`.
>
> Follow WF-001 and WF-002 including their redirects: a 401 on a write route sends the user to `/login?returnTo=…` and returns them to the original step after login (doc 06 §2 routing rules). Design that return-to behavior as a visible part of the login screen.
>
> Registration errors distinguish duplicate email from weak password. No success message that only says "Done".
>
> Return both screens, the error states, and the post-login return path.

**Inputs:** step 4, `docs/02-user-roles-and-flows.md` WF-001/002
**Deliverable:** auth screens + error states + returnTo behavior
**Check:** error copy names the actual problem and the fix

---

## Step 11 — Admin and support

**Prompt**

> Design the staff surfaces: `/admin`, `/admin/trains`, `/admin/schedules`, `/admin/bookings`, `/admin/refunds`, `/admin/users`, `/admin/audit`.
>
> Match permissions from `docs/02-user-roles-and-flows.md` §2–§3: admin sees everything; support sees booking oversight and the refund queue but not user/role admin. The same route must show a 403 state for a role without permission — design that 403 explicitly.
>
> These are dense operational screens: prioritize scan speed over decoration. Tables, filters, and a clear primary action per screen. Audit log entries read as sentences a human can audit.
>
> Return the dashboard, one CRUD screen (trains), one queue screen (refunds), and the 403 state.

**Inputs:** `docs/02-user-roles-and-flows.md` §2, §3, WF-008/009/010
**Deliverable:** dashboard, 1 CRUD, 1 queue, 403 state
**Check:** role differences are visible in the design, not only enforced by the server

---

## Step 12 — States pass

**Prompt**

> Audit every screen from steps 5–11 against `docs/06-ux-specification.md` §4.3–§4.6 and fix what is missing. For each screen produce: loading skeleton, empty state, validation state, error state, and the disabled state of its primary action.
>
> Error copy follows the API-error mapping table: every error code gets a human sentence and a next action. Remove any error that says only "Error" or "Something went wrong".
>
> Return a table: screen × state → what the user sees and what they can do.

**Inputs:** steps 4–11, `docs/06-ux-specification.md` §4.3–§4.6
**Deliverable:** screen × state coverage table
**Check:** no cell is empty; no cell contains a vague message

---

## Step 13 — Responsive, accessibility, motion

**Prompt**

> Run a quality pass across all screens from steps 5–11:
> - **Responsive:** 360px, 768px, 1280px. Seat map and admin tables need a mobile strategy — say what it is (reflow, scroll, or simplified view).
> - **Accessibility:** visible keyboard focus on every control, logical tab order through the booking wizard, status never communicated by color alone, form errors announced to screen readers, contrast checked against the palette from step 2.
> - **Motion:** respect `prefers-reduced-motion`. Keep exactly one orchestrated page-load moment — remove fade-and-slide entrances on every section and hover effects on every card.
>
> Return a diff-style list of what you changed per screen.

**Inputs:** steps 4–11
**Deliverable:** per-screen change list
**Check:** one memorable motion moment total; every interactive element has a focus state

---

## Step 14 — Copy and consistency review

**Prompt**

> Review all screen copy written in steps 5–11 as one system, using the `frontend-design` skill's writing guidance:
> - actions named the same way everywhere (a button that says "Pay" produces a toast that says "Paid")
> - active voice, sentence case, no ALL-CAPS labels, no filler
> - no apology, no vagueness in errors; empty states invite action
> - labels written from the passenger's view, not the system's (a passenger cancels a booking; they do not "initiate a refund workflow")
>
> Return a glossary of every action and status label used, then the list of strings you corrected to match it.

**Inputs:** all previous steps
**Deliverable:** glossary + corrected strings
**Check:** one label per concept; every correction references the glossary

---

## Step 15 — Build handoff

**Prompt**

> Compile the approved design into a handoff for implementation in `Frontend/`:
> - token file (color, type, spacing, radius) matching the step-2 plan
> - component inventory mapped to the `frontend-design` primitives already in `Frontend/src/components/`
> - a screen-by-screen list of routes from `docs/06-ux-specification.md` §2, each with its design file and states
> - the open items from `docs/product.md` §8 that block implementation
>
> Do not write component code in this step.

**Inputs:** all previous steps, `docs/product.md` §8
**Deliverable:** handoff doc
**Check:** every sitemap route has a design and a state list; no route is missing
