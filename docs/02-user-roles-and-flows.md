# 02 — User Roles, Permissions & Flows

Sources: `docs/README.md`, `AGENTS.md`. SRS (`docs/01-srs.md`) not yet created — FR traceability is stubbed as `FR-?`.
Resolved decision: **payment gateway = SSLCommerz**. All other open items are `MQ-*` (§9); flow choices marked **(A)** are assumptions pending approval.

## 1. Roles

| ID | Role | Definition | Auth level | Data scope |
| --- | --- | --- | --- | --- |
| ROLE-01 | Passenger | Registered traveler who searches, books, pays, cancels, and manages their own bookings. | Email + password, session (JWT/cookie) | Own account, own bookings |
| ROLE-02 | Support staff | Customer service: assists passengers with existing bookings and processes refunds within policy. | Email + password, staff account, MFA **(MQ-013)** | Read all bookings; limited payment view (masked); refund actions |
| ROLE-03 | Administrator | System owner: manages trains/schedules, users, roles, and final approvals. | Email + password, MFA **(MQ-013)** | Full, including audit logs |

Guests (unauthenticated) may browse/train-search only; any write action requires a role.

## 2. Permission catalog

| ID | Permission | Notes |
| --- | --- | --- |
| PM-001 | `account.register` | Public |
| PM-002 | `account.login` | Public |
| PM-003 | `account.passwordReset.self` | Ownership flow unowned → MQ-005 |
| PM-004 | `profile.view.self` | |
| PM-005 | `profile.update.self` | |
| PM-006 | `account.view.any` | Support: booking-relevant fields only |
| PM-007 | `account.role.assign` | Admin only |
| PM-008 | `account.status.suspend` | Support initiates, admin approves **(A)** → MQ-014 |
| PM-010 | `train.search` | Public |
| PM-011 | `booking.create` | Own account |
| PM-012 | `booking.view.self` | |
| PM-013 | `booking.cancel.self` | Within cancellation policy window **(A)** → MQ-003 |
| PM-014 | `booking.view.any` | Support, Admin |
| PM-015 | `booking.cancel.any` | Support (assisted, logged), Admin |
| PM-016 | `booking.refund.initiate` | Support within limit, Admin unlimited → MQ-006 |
| PM-017 | `booking.refund.approve` | Admin; auto-approve under limit **(A)** → MQ-006 |
| PM-020 | `train.manage` | Admin only |
| PM-021 | `schedule.manage` | Admin only (create/update/publish/cancel trips) |
| PM-022 | `train.view` | All roles |
| PM-030 | `payment.initiate` | Passenger, own booking |
| PM-031 | `payment.view.self` | |
| PM-032 | `payment.view.any` | Admin: full; Support: masked (no PAN) |
| PM-033 | `payment.refund.process` | Admin; Support within limit → MQ-006 |
| PM-040 | `dashboard.view` | Admin: full; Support: ops subset **(A)** |
| PM-041 | `auditLog.view` | Admin only |
| PM-042 | `user.list` | Admin only |
| PM-043 | `booking.view.analytics` | Admin only |

## 3. Role–permission matrix

✔ = allowed, ✘ = denied, **C** = conditional (policy/limit logged below).

| ID | Permission | Passenger | Support | Administrator |
| --- | --- | --- | --- | --- |
| PM-001 | account.register | ✔ | ✔ | ✔ |
| PM-002 | account.login | ✔ | ✔ | ✔ |
| PM-003 | account.passwordReset.self | ✔ | ✔ | ✔ |
| PM-004 | profile.view.self | ✔ | ✔ | ✔ |
| PM-005 | profile.update.self | ✔ | ✔ | ✔ |
| PM-006 | account.view.any | ✘ | ✔ | ✔ |
| PM-007 | account.role.assign | ✘ | ✘ | ✔ |
| PM-008 | account.status.suspend | ✘ | C | ✔ |
| PM-010 | train.search | ✔ | ✔ | ✔ |
| PM-011 | booking.create | ✔ | ✘ | ✘ |
| PM-012 | booking.view.self | ✔ | ✔ | ✔ |
| PM-013 | booking.cancel.self | C | ✔ | ✔ |
| PM-014 | booking.view.any | ✘ | ✔ | ✔ |
| PM-015 | booking.cancel.any | ✘ | C | ✔ |
| PM-016 | booking.refund.initiate | ✘ | C | ✔ |
| PM-017 | booking.refund.approve | ✘ | ✘ | ✔ |
| PM-020 | train.manage | ✘ | ✘ | ✔ |
| PM-021 | schedule.manage | ✘ | ✘ | ✔ |
| PM-022 | train.view | ✔ | ✔ | ✔ |
| PM-030 | payment.initiate | ✔ (own) | ✘ | ✘ |
| PM-031 | payment.view.self | ✔ | ✔ | ✔ |
| PM-032 | payment.view.any | ✘ | C (masked) | ✔ |
| PM-033 | payment.refund.process | ✘ | C | ✔ |
| PM-040 | dashboard.view | ✘ | C | ✔ |
| PM-041 | auditLog.view | ✘ | ✘ | ✔ |
| PM-042 | user.list | ✘ | ✘ | ✔ |
| PM-043 | booking.view.analytics | ✘ | ✘ | ✔ |

Conditions: PM-008/PM-015/PM-016 (C) — action logged with actor + reason; PM-013 — only within policy window (MQ-003); PM-016/PM-033 (Support) — refund amount ceiling (MQ-006); PM-032 (Support) — PAN/expiry never rendered; PM-040 (Support) — ops views only, no config/user admin.

## 4. Booking status model

`DRAFT → PENDING_PAYMENT → CONFIRMED → CANCELLED → REFUND_PENDING → REFUNDED`
`PENDING_PAYMENT → EXPIRED` (hold timeout)
`CONFIRMED → REFUND_PENDING` (assist-cancel path)
Terminal: `EXPIRED`, `REFUNDED`, `CANCELLED` (no refund due).
All transitions server-side; illegal transition = failure path (§6.4).

## 5. Workflows

Legend: **S** success, **A** alternative, **F** failure. FR references: `FR-?` until SRS exists.

### WF-001 Registration
Participants: Guest, Backend (`auth` module), MongoDB, Email service (if in scope → MQ-004).

**S1** Guest submits name/email/password → server validates (format, password strength, email uniqueness) → creates `UNVERIFIED` account → issues session → redirect to search.
**S2 (A)** Email verification required → account stays `UNVERIFIED`, verification link sent; login blocked until verified → **(A2)** verify link resent, resend rate-limited.

**F1** Duplicate email → 409, inline error, no account created.
**F2** Validation failure → 422 with field-level errors; no state change.
**F3** DB unavailable → 503 generic error; no partial account (transactional create).

```mermaid
sequenceDiagram
  participant G as Guest
  participant A as Auth module
  participant DB as MongoDB
  G->>A: POST /auth/register {name,email,password}
  A->>A: validate input (server-side)
  A->>DB: find email (unique)
  alt email exists
    A-->>G: 409 email already registered
  else new
    A->>DB: create account UNVERIFIED
    DB-->>A: account
    A-->>G: 201 + session
    Note over A: send verification mail if enabled (MQ-004)
  end
```

### WF-002 Login
**S1** Credentials valid → session issued → redirect to intended route.
**A1 (A)** Unverified email → block with resend option (MQ-004).
**A2** Session expired while browsing → redirect to login, return to original URL after auth.

**F1** Wrong credentials → 401, identical message for unknown email vs bad password; per-account + per-IP rate limit.
**F2** Account suspended (PM-008) → 403 with support contact prompt.
**F3** Rate limit exceeded → 429 with retry-after; audit entry.

```mermaid
sequenceDiagram
  participant U as User
  participant A as Auth module
  U->>A: POST /auth/login {email,password}
  A->>A: rate-limit check
  A->>A: verify credentials + account status
  alt valid
    A-->>U: session cookie + redirect
  else invalid
    A-->>U: 401 generic error
  end
```

### WF-003 Train search (PM-010)
**S1** Origin/destination/date (+ filters: class, time) → server queries published schedules → results with availability snapshot + fare → selectable.
**A1** No direct route → direct results empty, show next available dates / no-connection message (connectivity out of scope → MQ-015).
**A2** Date outside sales window → 422 with window bounds (sales window → MQ-016).

**F1** Invalid params (unknown station, bad date) → 422 field errors.
**F2** Availability source stale → results served with `as-of` timestamp; never silently present sold-out as available.

### WF-004 Booking (PM-011)
Preconditions: logged-in Passenger, search performed, seats available.
```mermaid
flowchart TD
  S[Select train, class, seats] --> V{Server: session valid & params valid?}
  V -- no --> E1[422/401 error, back to search]
  V -- yes --> H{Seat(s) free?}
  H -- no --> E2[Conflict: suggest alternate seats/train]
  H -- yes --> HOL[Hold seats TTL T]
  HOL --> C[Create booking PENDING_PAYMENT + PNR]
  C --> P[Go to payment WF-005]
  HOL -. expires . --> EXP[EXPIRED, seats released]
  P -->|paid| CONF[CONFIRMED, ticket issued]
  P -->|failed/cancelled| CAN[re-enter WF-005 or CANCELLED/EXPIRED]
```
**S1** Select → server holds seats (TTL, MQ-008) → booking `PENDING_PAYMENT`, PNR issued → payment page.
**A1** One of N seats taken mid-flow → partial conflict: keep free seats if passenger accepts, else abort hold.
**A2** Hold expires before payment → `EXPIRED`, seats released, booking reopenable via new search.
**A3** Passenger returns to an existing unpaid booking → resume at WF-005 while hold valid.

**F1** Not authenticated → 401 → login → return to booking.
**F2** Seat conflict on submit → 409, no booking persisted.
**F3** Fare changed between search and submit → refuse creation, show new fare, require re-confirm **(A)**.
**F4** Duplicate submit (double-click/retry) → idempotency key returns the same booking, never two.

### WF-005 Payment — SSLCommerz (PM-030)
**S1** Booking `PENDING_PAYMENT` → backend creates SSLCommerz session (amount, PNR, success/fail/cancel URLs, IPN URL) → redirect to gateway → passenger pays → SSLCommerz redirects + sends IPN → backend **verifies** transaction server-side (validation API, not client-reported status) → status `CONFIRMED` → ticket/PNR shown.
**A1** IPN delayed/lost → backend polls validation API before hold expiry → confirm or expire.
**A2** Passenger pays, then clicks Back → session re-validated on return, no double charge.
**A3** Amount mismatch returned → reject, flag transaction for admin review, booking stays unpaid.

```mermaid
sequenceDiagram
  participant P as Passenger
  participant B as Booking/Payment module
  participant G as SSLCommerz
  participant I as IPN endpoint
  P->>B: POST /bookings/:id/pay
  B->>B: verify ownership + status PENDING_PAYMENT
  B->>G: create session (amount, PNR, IPN URL)
  G-->>B: session key
  B-->>P: 302 to gateway
  P->>G: complete payment
  G-->>P: redirect success/cancel/fail
  G->>IPN: POST /payments/ipn
  B->>G: validation API call
  alt verified OK + amount match + not seen before
    B->>B: booking CONFIRMED, store txn id
    B-->>P: ticket + PNR
  else invalid/duplicate/amount mismatch
    B-->>P: payment error page (retry / support)
    Note over B: audit entry, no state change on duplicate
  end
```
**F1** Gateway declined → status `FAILED`, booking stays `PENDING_PAYMENT`, retry offered.
**F2** Passenger cancels at gateway → return to unpaid booking, hold countdown continues.
**F3** Hold expires while on gateway → late IPN: verify against expiry rule → `EXPIRED` with support path (funds-taken case = MQ-010).
**F4** IPN never arrives and validation unreachable → payment `UNKNOWN`; booking locked pending reconciliation; visible to Support (PM-014) — retry cadence → MQ-011.
**F5** Double IPN / replayed callback → idempotent by transaction id; only first accepted.

### WF-006 Cancellation (PM-013 / PM-015)
Preconditions: booking `CONFIRMED`, not departed, within policy window (MQ-003).
```mermaid
flowchart TD
  R{Actor} -->|Passenger| O[Own booking CONFIRMED]
  R -->|Support/Admin| O2[Any booking CONFIRMED]
  O --> W{Within policy window?}
  O2 --> W
  W -- yes --> C[Cancel: release seats, status CANCELLED]
  W -- no --> N[Refund policy: none/partial per MQ-003]
  C --> RF[Refund workflow WF-007]
  N --> RF
  O -. -->|already cancelled/expired| E1[409 idempotent no-op]
  O -. -->|departed| E2[409 cannot cancel after departure]
```
**S1** Passenger cancels own `CONFIRMED` booking → server re-checks window + departure → seats released, status `CANCELLED`, refund request queued (WF-007), confirmation shown.
**A1** Support-assisted cancel → same rules, reason recorded, actor = support, audit entry.
**A2** Cancel after free window → allowed only if policy permits partial/no refund (MQ-003) → `CANCELLED` + refund entitlement flag.
**A3** Repeat cancel request → idempotent, returns current state.

**F1** Not owner (Passenger) → 403, no state change.
**F2** Booking not found / wrong status → 404/409.
**F3** Departed trip → 409 with support contact.
**F4** Departure imminent (< cutoff, MQ-009) → blocked with message.

### WF-007 Refund (PM-016/PM-017/PM-033)
**S1** Eligible cancellation → Support/Admin approves (or auto under limit **(A)**, MQ-006) → backend calls SSLCommerz refund API with original txn id → `REFUND_PENDING` → gateway confirms → `REFUNDED`, amount recorded, passenger notified (MQ-007).
**A1** Partial refund (policy deduction) → amount + reason stored; passenger sees breakdown.
**A2** Gateway slow → `REFUND_PENDING` with scheduled retry, visible on dashboard (PM-040).
**A3** Refund to original method unavailable → escalate to admin (alternate method out of MVP → MQ-017).

```mermaid
sequenceDiagram
  participant S as Support/Admin
  participant B as Refund module
  participant G as SSLCommerz
  S->>B: POST /bookings/:id/refund {amount, reason}
  B->>B: authorize (limit check) + policy calc
  B->>G: refund API (original txn id, amount)
  alt accepted
    B->>B: status REFUND_PENDING
    G-->>B: IPN/callback confirmed
    B->>B: status REFUNDED
    B-->>S: receipt + audit entry
  else rejected
    B-->>S: error, booking unchanged, retry allowed
  end
```
**F1** Support exceeds refund limit → 403, escalates to Admin (PM-017).
**F2** Gateway rejects (expired window/txn mismatch) → 422, status unchanged, audit entry.
**F3** Duplicate refund request → idempotent; second call returns existing refund record.
**F4** Refund exceeds captured amount → rejected before gateway call.

### WF-008 Train & schedule administration (PM-020/PM-021) — Admin only
```mermaid
flowchart TD
  A[Admin: trains/schedules] --> E[Edit train or schedule]
  E --> V[Server validation: stations, times, class capacity]
  V -- invalid --> ER[422 field errors]
  V -- valid --> D{Affects existing CONFIRMED bookings?}
  D -- no --> P[Publish immediately]
  D -- yes --> W[Warn + change-impact list]
  W -->|confirm| P
  W -->|cancel| AB[Discard changes]
  P --> AU[Audit entry PM-041]
```
**S1** Create/update train (name, classes, amenities) → validate → publish → searchable immediately.
**S2** Create/update schedule (route, times, dates, capacity) → validate → publish.
**A1** Editing a schedule with sold seats → impact report shown; admin must confirm; capacity cannot drop below sold count (MQ-018 for downgrade rules).
**A2** Cancel a trip → all `CONFIRMED` bookings flagged for bulk cancellation + refund (bulk flow → MQ-019).

**F1** Invalid data (arrival ≤ departure, unknown station) → 422.
**F2** Unauthorized role → 403.
**F3** Concurrent conflicting edit → 409 with latest version, no overwrite.

### WF-009 Booking oversight & support assistance (PM-006/PM-014/PM-015/PM-032)
**S1** Support searches booking by PNR/email/phone → masked payment details → details view.
**A1** Assist cancel → WF-006 A1.
**A2** Assist refund → WF-007 within limit; else escalate.
**A3** Passenger identity unverifiable (email+last-4 style check **(A)**, MQ-012) → refuse data disclosure.

**F1** Lookup returns nothing → 404, no existence hints beyond generic message.
**F2** Support attempts action beyond limit/permission → 403 + audit entry.

### WF-010 User & role administration (PM-042/PM-007/PM-008) — Admin only
**S1** Admin lists users → creates Support/Admin account → assigns role → account active, audit entry.
**A1** Suspend account → active sessions revoked; suspend reason recorded.
**A2** Admin removes own elevated role → blocked if last admin (MQ-014).

**F1** Non-admin attempts → 403.
**F2** Assigning role to nonexistent user → 404.
**F3** Self-demotion of last admin → 409.

## 6. Journey summary (role × journey)

| Role | Journeys |
| --- | --- |
| Passenger | Register → Login → Search → Book → Pay (SSLCommerz) → View ticket → Cancel → Track refund |
| Support | Login → Dashboard (ops) → Lookup booking → Assist cancel → Initiate refund → Audit trail of own actions |
| Administrator | Login → MFA → Train/schedule mgmt → Booking oversight → Refund approval → User/role mgmt → Audit/analytics |

## 7. Traceability

| Workflow | Permissions | FR (pending SRS) |
| --- | --- | --- |
| WF-001/002 | PM-001…008 | FR-? (auth) |
| WF-003 | PM-010 | FR-? (search) |
| WF-004 | PM-011,012 | FR-? (booking) |
| WF-005 | PM-030,031,032 | FR-? (payment) |
| WF-006/007 | PM-013,015,016,017,033 | FR-? (cancellation/refund) |
| WF-008 | PM-020,021,041 | FR-? (admin) |
| WF-009 | PM-006,014,032 | FR-? (support) |
| WF-010 | PM-007,008,042 | FR-? (admin users) |

## 8. Assumptions pending approval **(A)**

A1: guest search allowed without login. A2: booking requires login. A3: email verification optional. A4: passengers may cancel their own bookings. A5: refund auto-approve under configured limit. A6: support sees ops dashboard subset. A7: fare change forces re-confirm. A8: support verifies passenger identity before disclosure. A9: last-admin self-demotion blocked. A10: support suspend is a proposal only (MQ-014).

## 9. Open requirements (MQ) — not invented

- **MQ-001** (carried) Email/SMS service availability for notifications.
- **MQ-003** Cancellation policy: free window, cutoff time, partial refund tiers.
- **MQ-004** Is email verification required? Owns verification/reset infra?
- **MQ-005** Password reset ownership (self-serve vs support-assisted).
- **MQ-006** Refund amount limit for Support; auto-approve threshold.
- **MQ-007** Notification channels for confirm/cancel/refund (MQ-001).
- **MQ-008** Seat-hold TTL value.
- **MQ-009** Departure cutoff for cancellation.
- **MQ-010** Handling of funds captured after hold expiry (late IPN).
- **MQ-011** Reconciliation cadence when SSLCommerz validation is unreachable.
- **MQ-012** Passenger identity-verification procedure for support disclosure.
- **MQ-013** MFA requirement for Support/Administrator.
- **MQ-014** Account suspension authority; last-admin rule.
- **MQ-015** Connecting routes/itineraries in scope?
- **MQ-016** Sales window (booking horizon) bounds.
- **MQ-017** Refund method if original-method refund unavailable.
- **MQ-018** Schedule capacity reduction rules with sold seats.
- **MQ-019** Bulk cancellation/refund flow for cancelled trips.
- **MQ-002, MQ-016…** (from SRS: fare rules/concessions, scale targets, compliance) — merge when `docs/01-srs.md` exists.
