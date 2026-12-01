# 03 — Domain Model & Business Rules

Role: railway domain + senior backend architecture view.
Sources: `docs/README.md`, `docs/02-user-roles-and-flows.md`. SRS not yet created — FR refs are `FR-?`.
Rule IDs: `BR-xxx`. Assumptions: **(A)**. Open requirements: `MQ-xxx` (carried from doc 02 and expanded here).

## 1. Modeling principles

1. **Master data vs dated instances.** `Train`, `Station`, `Route` are master data. Nothing is sellable until a **Journey** exists — a dated instance of a train running a route.
2. **Inventory lives on segments, not on the trip.** A seat's availability is a set of station-to-station legs, not a boolean. This is the core of multi-stop operation.
3. **Derived data is never stored as truth.** "Seat free" is always computed (or kept as maintained leg rows) from leg-level reservations — never from a single `booked: boolean`.
4. **All money in minor units** (integer paisa for BDT), never floats. **(A)** currency = BDT (SSLCommerz) → confirm MQ-020.
5. **Timezone:** every timestamp stored UTC; journey dates and departure times interpreted in station-local time with an explicit offset. → MQ-021 (tz/DST policy).

## 2. Entity model

```mermaid
erDiagram
  STATION ||--o{ ROUTE_STOP : "appears in"
  ROUTE ||--o{ ROUTE_STOP : "has"
  TRAIN ||--o{ TRAIN_STOP : "has layout on"
  ROUTE ||--o{ TRAIN_STOP : "runs"
  TRAIN ||--o{ COACH : "has"
  COACH ||--o{ SEAT : "contains"
  TRAIN ||--o{ JOURNEY : "instantiates"
  ROUTE ||--o{ JOURNEY : "instantiates"
  JOURNEY ||--o{ SEGMENT : "derives"
  JOURNEY ||--o{ BOOKING : "carries"
  BOOKING ||--o{ PASSENGER : "names"
  BOOKING ||--o{ SEAT_HOLD : "allocates"
  SEAT_HOLD ||--o{ LEG : "occupies"
  BOOKING ||--o| PAYMENT : "settled by"
  PAYMENT ||--o{ REFUND : "may refund"
  PASSENGER ||--o{ BOOKING : "owns"
```

| Entity | Key fields | Notes |
| --- | --- | --- |
| Station | `code` (unique), `name`, `city`, `timezone` | Human-facing code e.g. `DHK`, `CTG` → MQ-022 |
| Route | `code`, `direction`, ordered `RouteStop[]` | `RouteStop = {seq, station, arrivalOffsetMin, departureOffsetMin, dwellMin}` |
| Train | `number`, `name`, `coachLayout[]` | Master; `coachLayout = [{code, class, seats[]}]` |
| TrainStop | derived per run: which route's stops apply | Route↔train association; conflict rules in §4 |
| Journey | `journeyId`, `trainId`, `routeId`, `serviceDate` | One dated run; the inventory scope |
| Segment | `journeyId`, `seq`, `fromStop`, `toStop`, `depTime`, `arrTime` | Derived legs; sellable OD pairs in §5 |
| Coach/Seat | `journeyId + coachCode + seatNo` | Seat identity scoped to journey (extra coaches → MQ-018) |
| Booking | `pnr`, `journeyId`, `status`, `passengers[]` | PNR unique, generated server-side |
| SeatHold | `bookingId`, `coachCode`, `seatNo`, `fromStop`, `toStop`, `expiresAt` | Occupies a set of legs |
| Leg | `journeyId, coachCode, seatNo, seq` — one row per occupied leg | Atomicity anchor, §6.4 |
| Payment | `bookingId`, `gatewayTxnId`, `amountMinor`, `status` | SSLCommerz session + IPN |
| Refund | `paymentId`, `amountMinor`, `status`, `reason` | Gateway refund API |

## 3. Stations & routes

- **BR-001** Station codes are unique and immutable; routes reference stations by id, never by name.
- **BR-002** A `RouteStop.seq` is dense (1..k) and strictly increasing; a station appears at most once per route direction.
- **BR-003** Offsets are monotonic: `departureOffset(seq) < arrivalOffset(seq+1)` and `arrival < departure` within a stop (dwell > 0).
- **BR-004** Bidirectional operation = two Route records (up/down), each with its own stop order.
- **BR-005** Editing a route used by any future Journey is versioned (`routeVersion`); existing journeys keep their snapshot. → MQ-023 (edit vs clone policy)

## 4. Trains & train stops

- **BR-010** A Train has a coach layout: ordered coaches (`A, B, C…`), each with `class` (e.g. `SNIGDHA`, `S_CHAIR` **(A)** naming → MQ-024) and a deterministic seat-numbering rule.
- **BR-011** Seat numbers are unique **within a coach**; identity = `(journeyId, coachCode, seatNo)`.
- **BR-012** The same physical Train instance may serve only one Journey at a time; overlapping service windows (including turnaround + cleaning buffer) are rejected at creation. Buffer value → MQ-025.
- **BR-013** A Train+Route pairing must satisfy: `coachLength × platform constraints`, station count ≤ layout limits — validated when publishing a schedule.
- **BR-014** Train stops on a journey come from the Route (offsets), not entered ad hoc per trip.

## 5. Dated journeys, stops & sellable pairs — multi-stop core

**Journey** = `train + route + serviceDate`. From `k` stops we derive the leg set:

- Legs (consecutive): `L1 = 1→2`, `L2 = 2→3`, … `L(k-1)`.
- Sellable OD pairs: every `(i, j)` with `i < j` → `k*(k-1)/2` pairs. A booking names one OD pair and occupies exactly legs `i … j-1`.

**Segment representation:** a booking `from stop i to stop j` = stop-interval **`[i, j)` (half-open)**. Two bookings conflict iff their intervals intersect.

**BR-020** A booking must use a legal OD pair of the journey's route (both stops exist, `i < j`); no virtual/invisible stops.
**BR-021** Bookings are whole-OD only: no open-jaw, no through-travel outside the journey, no mid-journey alight-then-reboard as one ticket (reboard = separate booking, subject to availability). → MQ-026 for through/interline.
**BR-022** Inventory queries are per-OD: "seat X free for S1→S3" does **not** imply free for S1→S4.

### 5.1 Overlap rule (the central rule)

**BR-023 (non-overlap law)** Two SeatHolds on the same `(journeyId, coachCode, seatNo)` are compatible **iff** their stop-intervals do not intersect:

```
conflict(A, B)  ⇔  A.from < B.to  ∧  B.from < A.to
```

Touching intervals (`A.to == B.from`) **do not conflict** — passenger A alights as passenger B boards. **(A)** no cleaning buffer between legs on the same seat → MQ-027 (buffer/coach-rotation).

### 5.2 Worked example

Route R-1: **DHK (1) – TNG (2) – JASH (3) – CTG (4) – COX (5)**, coach `B`, seat `B12`:

| Booking | OD | Interval | Legs occupied | Compatible with above? |
| --- | --- | --- | --- | --- |
| P-1 | DHK→JASH | `[1,3)` | L1, L2 | — |
| P-2 | JASH→COX | `[3,5)` | L3, L4 | ✔ with P-1 (touch at stop 3) |
| P-3 | TNG→CTG | `[2,4)` | L2, L3 | ✘ with P-1 (L2), ✘ with P-2 (L3) |
| P-4 | DHK→TNG | `[1,2)` | L1 | ✘ with P-1, ✔ with P-2, ✘ with P-3 |
| P-5 | CTG→COX | `[4,5)` | L4 | ✔ with P-1, ✘ with P-2/P-3 |

Same seat `B12` therefore carries **P-1, P-2, P-5** on one run — three passengers, zero overlap.

**BR-024** Passenger manifests are per booking, not per seat; a seat may legitimately belong to different PNRs on different segments of the same journey.
**BR-025** Coach-level occupancy must also consider **alighting at intermediate stops**: a seat occupied on L1 only is sellable for L2 onward; the availability view must be leg-aware, never "coach full ⇒ train full".

### 5.3 Availability computation

- Per `(journeyId, coachCode, seatNo)` maintain the set of occupied legs (or interval list).
- `available(i,j) ⇔ no occupied leg in {i..j-1}`.
- Response groups free seats per OD; a search from S1 must show S1→S2 free separately from S1→S4 free.
- Complexity guard: leg rows are indexed `(journeyId, seq, coachCode, seatNo)`; availability reads must not scan the whole journey (NFR target → SRS).

## 6. Seat allocation & hold

**BR-030 (atomic allocation)** Allocation inserts one **Leg row per occupied leg** inside a transaction with a unique constraint on `(journeyId, coachCode, seatNo, seq)`. The DB constraint — not application logic — guarantees no double-sell.
**BR-031 (deterministic choice)** Prefer: same class → lower coach index → contiguous groups for multi-passenger bookings → lowest free seat number. Two concurrent identical requests resolve to one winner; loser retries with the next free seat.
**BR-032 (hold = tentative allocation)** A hold is created only with a booking in `PENDING_PAYMENT`; it is released automatically when:
- the TTL expires (default **10 min** **(A)** → MQ-008), or
- payment fails terminally / payer cancels, or
- the booking is cancelled.
**BR-033** Hold expiry is enforced by (a) `expiresAt` checked on every read/write of the allocation, and (b) a sweeper job; lazy check is authoritative so a dead sweeper cannot leak seats.
**BR-034 (no silent overbooking)** If a hold is expired while an IPN for it later succeeds, see BR-052 — never re-allocate an occupied leg and never mark two bookings `CONFIRMED` for one leg.
**BR-035 (idempotency)** Booking creation carries an idempotency key; retries return the same booking. Payment callbacks are idempotent by `gatewayTxnId`.
**BR-036 (multi-passenger)** One booking may hold multiple legs across seats/coaches of the same class; allocation is all-or-nothing (no partial holds).
**BR-037** Seat assignment is immutable after `CONFIRMED` unless an explicit re-seat operation exists (out of MVP → MQ-028).

## 7. Booking states

```mermaid
stateDiagram-v2
  [*] --> PENDING_PAYMENT: create + hold (BR-030)
  PENDING_PAYMENT --> CONFIRMED: payment VERIFIED (BR-050)
  PENDING_PAYMENT --> EXPIRED: hold TTL / terminal pay fail (BR-032)
  PENDING_PAYMENT --> CANCELLED: payer abandons / policy cancel
  CONFIRMED --> CANCEL_REQUESTED: cancel requested (within window)
  CANCEL_REQUESTED --> CANCELLED: cancelled, seats released
  CANCEL_REQUESTED --> CONFIRMED: cancel rejected/failed (rollback)
  CANCELLED --> REFUND_PENDING: refund initiated
  REFUND_PENDING --> REFUNDED: gateway confirmed full
  REFUND_PENDING --> PARTIALLY_REFUNDED: partial refund
  REFUND_PENDING --> REFUND_FAILED: gateway rejected (retry)
  EXPIRED --> [*]
  REFUNDED --> [*]
  PARTIALLY_REFUNDED --> [*]
```

**BR-040** Legal transitions only; every transition is server-validated, logged (`actor`, `reason`, `at`), and rejected with 409 otherwise.
**BR-041** `CONFIRMED` = payment verified **and** legs still held; both conditions re-checked atomically.
**BR-042** `EXPIRED` and `CANCELLED` (without refund due) release all legs immediately; release is transactional with the status write.
**BR-043** `CANCEL_REQUESTED` keeps the seat blocked until resolved (refund path) — never released optimistically.
**BR-044** Terminal states are immutable; no transitions out of `REFUNDED`/`PARTIALLY_REFUNDED`.
**BR-045** Passenger-facing status vocabulary is a projection of internal states (a passenger never sees `CANCEL_REQUESTED`; show "cancellation in progress"). **(A)**

## 8. Payments (SSLCommerz)

```mermaid
stateDiagram-v2
  [*] --> INITIATED: POST /bookings/:id/pay (BR-050)
  INITIATED --> AWAITING_GATEWAY: session created, redirect
  AWAITING_GATEWAY --> VERIFIED_SUCCESS: IPN/validation OK + amount match
  AWAITING_GATEWAY --> VERIFIED_FAILED: declined / fail callback
  AWAITING_GATEWAY --> CANCELLED_BY_PAYER: cancel callback
  AWAITING_GATEWAY --> UNKNOWN: no IPN, validation unreachable (MQ-011)
  AWAITING_GATEWAY --> AMOUNT_MISMATCH: amount/currency mismatch (freeze)
  VERIFIED_SUCCESS --> REFUND_PENDING: refund initiated
  VERIFIED_FAILED --> [*]
  AMOUNT_MISMATCH --> [*]: admin review
  UNKNOWN --> VERIFIED_SUCCESS: late reconciliation
  UNKNOWN --> VERIFIED_FAILED: late reconciliation
```

**BR-050** Booking → `CONFIRMED` only on server-side validation API success (`validate`/IPN), never on the browser redirect or client-reported status.
**BR-051** Verify: `gatewayTxnId` matches session, **amount and currency equal** the booking's `amountMinor`, and transaction not previously consumed.
**BR-052** Late IPN after hold expiry: freeze both bookings involved — if funds were captured, escalate to Support with `UNKNOWN`/manual resolution (auto-release vs auto-confirm is an open policy) → MQ-010.
**BR-053** Duplicate/replayed IPN → idempotent; state advances once, subsequent callbacks return 200 without change.
**BR-054** Amount mismatch → never confirm; booking remains unpaid; transaction flagged for admin (PM-041 audit).
**BR-055** `UNKNOWN` blocks seat release and blocks re-booking of those legs until reconciled.
**BR-056** Payment amount = Σ fares of all held segments for the OD, computed server-side from the journey's fare table at creation; gateway amount is derived from the booking, never sent by the client.
- Fare computation rules (base fare/km, class multipliers, concessions, dynamic pricing) → MQ-002 (carried, unresolved).

## 9. Cancellation & refunds

**BR-060** Cancellation allowed only if: actor authorized (PM-013/PM-015), booking `CONFIRMED` or `CANCEL_REQUESTED` (idempotent), journey not departed, and within policy window.
- Policy: free-cancellation window, cutoff before departure, partial-refund tiers — **not defined** → MQ-003 (open).
- **BR-061** Cancellation is whole-booking in MVP (no per-passenger or per-segment partial cancellation) → MQ-029.
- **BR-062** On cancel: legs released in the same transaction as `CANCELLED`; downstream refund is a separate, resumable step (never block seat release on the gateway).
- **BR-063** Refund amount = min(captured, policy entitlement); refund rows record `amountMinor`, `reason`, `actor`.
- **BR-064** Refund executes via SSLCommerz refund API against the original `gatewayTxnId`; `REFUND_PENDING` → `REFUNDED` only on gateway confirmation; retries scheduled with backoff; repeated failure → `REFUND_FAILED` → visible to Support/Admin.
- **BR-065** Over-refund impossible: sum(refunds) ≤ captured − prior refunds, enforced in code + DB check.
- **BR-066** Refund idempotency: one active refund per booking per attempt; duplicate requests return the existing record.
- **BR-067** Trip cancelled by administration → all `CONFIRMED` bookings enter bulk cancellation + refund (bulk flow undefined → MQ-019); passengers notified (channels undefined → MQ-001/007).
- **BR-068** No refund due (`EXPIRED`, policy-zero cases) → status `CANCELLED`, no refund record.

## 10. Edge cases

| # | Case | Rule / behavior |
| --- | --- | --- |
| E-01 | Alight and next passenger boards same seat at same stop | Allowed: intervals `[i,j)` and `[j,m)` don't intersect (BR-023) |
| E-02 | Seat free S1→S2 but occupied S2→S4; request S1→S4 | Not available; availability is OD-specific (BR-022/025) |
| E-03 | Passenger books DHK→CTG, another wants DHK→TNG | Conflict on L1 → different seat offered |
| E-04 | Same seat sold on two *different* dates/journeys | Always allowed — inventory scope is `journeyId` |
| E-05 | Same physical train double-booked on overlapping service windows | Prevented at schedule creation (BR-012) |
| E-06 | Hold expires while gateway page open, then IPN succeeds | Freeze + manual resolution (BR-052, MQ-010) |
| E-07 | Two passengers submit last free seat simultaneously | Unique leg index arbitrates; loser gets 409 + alternatives (BR-030/031) |
| E-08 | Double-click "Book" | Idempotency key → same PNR (BR-035) |
| E-09 | Duplicate IPN | Idempotent, one state change (BR-053) |
| E-10 | Validation API down during callback window | `UNKNOWN`, seats locked pending reconciliation (BR-055, MQ-011) |
| E-11 | Booking spans midnight / DST | Store UTC; journey date anchored to origin-station local date (MQ-021) |
| E-12 | Coach added/removed after sales start | Capacity/sold-seat impact rules undefined → MQ-018 |
| E-13 | Station closed / route diverted after sales | Journey-level cancellation path (BR-067, MQ-019) |
| E-14 | Cancel mid-booking flow after seat conflict on retry | Old hold released, new allocation attempted or abort (BR-036) |
| E-15 | Passenger wants to change date (rebook) | Not in MVP → MQ-030 |
| E-16 | Waitlist when no free seat | Not in MVP → MQ-031 |
| E-17 | Availability computed while a leg transaction is in flight | Reads see committed legs only; hold rows written transactionally (BR-030) |
| E-18 | Sweep job down for hours | Lazy `expiresAt` check still prevents over-hold (BR-033) |
| E-19 | Search shows seat free, booking finds it taken | 409 + fresh availability (doc 02, WF-004 F2) |
| E-20 | Fare changed between search and submit | Recompute, require re-confirm **(A)** (doc 02, WF-004 F3) |

## 11. State ownership summary

| Concern | States | Authority |
| --- | --- | --- |
| Booking | PENDING_PAYMENT, CONFIRMED, CANCEL_REQUESTED, CANCELLED, EXPIRED, REFUND_PENDING, REFUNDED, PARTIALLY_REFUNDED, REFUND_FAILED | Booking module, server-side |
| Payment | INITIATED, AWAITING_GATEWAY, VERIFIED_SUCCESS, VERIFIED_FAILED, CANCELLED_BY_PAYER, UNKNOWN, AMOUNT_MISMATCH | Payment module + SSLCommerz callbacks |
| Leg/seat | held (with `expiresAt`) / occupied / free | Allocation rules BR-030…037 |
| Refund | PENDING, CONFIRMED, FAILED | Refund module + gateway |

## 12. Open requirements (MQ) — not invented here

Carried: **MQ-001/007** notification channels · **MQ-002** fare rules/concessions · **MQ-003** cancellation/refund policy · **MQ-008** hold TTL · **MQ-010** late-IPN-after-expiry policy · **MQ-011** reconciliation cadence · **MQ-018** coach/capacity change rules · **MQ-019** bulk cancellation.

New: **MQ-020** currency/locale · **MQ-021** timezone & midnight-crossing policy · **MQ-022** station code scheme · **MQ-023** route edit vs clone/versioning · **MQ-024** class taxonomy/naming · **MQ-025** turnaround/cleaning buffer for train reuse · **MQ-026** through/interline bookings · **MQ-027** seat-coaching buffer between consecutive passengers · **MQ-028** re-seat after confirmation · **MQ-029** per-passenger/per-segment cancellation · **MQ-030** reschedule/rebook · **MQ-031** waitlist.

Assumptions **(A)**: currency BDT; hold TTL 10 min; passenger status vocabulary projection; no seat-coaching buffer; no segment-level cancellation in MVP.
