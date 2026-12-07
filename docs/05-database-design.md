# 05 — Database Design (MongoDB)

Sources: `docs/03-domain-rules.md` (BR-*), `docs/02-user-roles-and-flows.md`, `docs/adr/ADR-0003-mongodb-access.md`.
No application code in this document. Field names below are the contract for repositories.

## 1. Design decisions (embedded vs referenced)

| Data | Choice | Rationale |
| --- | --- | --- |
| Route → stops | **Embedded** `routeStops[]` | ≤ 30 stops, always read with the route, immutable when versioned (BR-005) |
| Train → coaches/seats | **Embedded** `coachLayout[]` | ≤ 20 coaches × 40 seats ≈ 800 small subdocs, far under 16 MB; read whole on journey creation |
| Journey ← train/route | **Reference + embedded snapshot** | `trainId`, `routeId` + `stops[]`, `coachLayout[]` snapshot: journeys are immutable views (BR-005/014) |
| Journey → occupancy | **Referenced** `seatLegs` collection | Volume (seats × legs), written concurrently, needs its own indexes/transactions |
| Booking → journey | **Reference** `journeyId` + denormalized `od` (from/to), `serviceDateSnapshot` | Avoids joins for the ticket; snapshot protects against route edits |
| Booking → legs | **Reference** via `legs[]` of `{coachCode, seatNo, legs[]}` + ownership inside `seatLegs.bookingId` | Leg rows carry the authority; the booking copy is a projection |
| Booking → payment/refund | **Reference** | 1 payment per booking enforced by unique `bookingId` on `payments`; refunds are 1:N |
| User → bookings | **Reference** both ways (`bookings.userId`, `users` denorms nothing) | Bookings are high-volume; never embed into user |
| Session, job, idempotency | Own collections | Ephemeral, TTL-driven, high churn |

## 2. Entity relationship diagram

```mermaid
erDiagram
  STATIONS ||--o{ ROUTES : "appears in"
  ROUTES ||--o{ JOURNEYS : "instantiates"
  TRAINS ||--o{ JOURNEYS : "instantiates"
  TRAINS ||--o{ COACH_LAYOUT : "embeds"
  JOURNEYS ||--o{ SEAT_LEGS : "inventory of"
  JOURNEYS ||--o{ BOOKINGS : "carries"
  USERS ||--o{ BOOKINGS : "owns"
  BOOKINGS ||--o{ PASSENGERS : "embeds"
  BOOKINGS ||--o{ SEAT_LEGS : "holds (bookingId)"
  BOOKINGS ||--|| PAYMENTS : "settled by"
  PAYMENTS ||--o{ REFUNDS : "may refund"
  USERS ||--o{ SESSIONS : "has"
  USERS ||--o{ AUDIT_LOGS : "acts in"
  JOBS ||--o{ BOOKINGS : "expires / reconciles"

  STATIONS {
    ObjectId _id PK
    string code UK
  }
  ROUTES {
    ObjectId _id PK
    int version
  }
  TRAINS {
    ObjectId _id PK
    string number UK
  }
  JOURNEYS {
    ObjectId _id PK
    string serviceDate
  }
  SEAT_LEGS {
    ObjectId _id PK
    ObjectId journeyId FK
    string coachCode
    string seatNo
    int legSeq UK
  }
  BOOKINGS {
    ObjectId _id PK
    string pnr UK
    string idempotencyKey UK
    string status
  }
  PAYMENTS {
    ObjectId _id PK
    string gatewayTxnId UK
    ObjectId bookingId UK
  }
  REFUNDS {
    ObjectId _id PK
    ObjectId paymentId FK
  }
  USERS {
    ObjectId _id PK
    string email UK
  }
  SESSIONS {
    ObjectId _id PK
    string token UK
  }
```

## 3. Collections

### 3.1 `stations`

| Field | Type | Validation |
| --- | --- | --- |
| `code` | string | unique, `^[A-Z]{2,5}$`, immutable |
| `name`, `city` | string | required, trim, max 120 |
| `timezone` | string | IANA name, required (MQ-021) |
| `createdAt`, `updatedAt` | Date | server-set (`$currentDate`) |

Index: **unique `code`**; `text` on `name, city` for search (or precomputed station list in API cache).

### 3.2 `routes`

| Field | Type | Validation |
| --- | --- | --- |
| `code` | string | unique |
| `direction` | string enum `UP/DOWN` | required |
| `version` | int | monotonic (BR-005) |
| `routeStops[]` | array | `seq` dense 1..k unique, `stationId` refs unique, `arrivalOffsetMin < departureOffsetMin`, offsets monotonic (BR-003) |

Embedded document shape: `routeStops: [{ seq, stationId, code, arrivalOffsetMin, departureOffsetMin, dwellMin }]` — code denormalized for display.

Indexes: **unique `(code, direction, version)`**; multikey `(routeStops.stationId)` for routes-through-station.

### 3.3 `trains`

| Field | Type | Validation |
| --- | --- | --- |
| `number` | string | unique |
| `name` | string | required |
| `coachLayout[]` | array | `code` unique within train; `class` from allowed enum (MQ-024); `seats[]` with unique `seatNo` per coach, seat attributes (`type: WINDOW|AISLE|MIDDLE`, `deck`) |
| `active` | boolean | soft delete only |

`coachLayout: [{ code, class, seatSeqStart, seats: [{ seatNo, type }] }]`. Validation: max coaches/max seats bounds (BR-013).

Index: **unique `number`**; `class` multikey (filter by offering).

> Embedded (not a `seats` collection): seat definitions are immutable master data with no independent lifecycle; a `seats` collection would need a join on every journey creation for zero benefit.

### 3.4 `journeys` — the inventory scope

```json
{
  "_id": ObjectId("..."),
  "trainId": ObjectId("..."),
  "trainNumber": "701",
  "routeId": ObjectId("..."),
  "routeVersion": 3,
  "serviceDate": ISODate("2027-01-15T00:00:00Z"),
  "status": "SCHEDULED | SALES_OPEN | CLOSED | DEPARTED | COMPLETED | CANCELLED",
  "stops": [
    { "seq": 1, "code": "DHK", "arrivalOffsetMin": null, "departureOffsetMin": 0 },
    { "seq": 2, "code": "TNG", "arrivalOffsetMin": 60, "departureOffsetMin": 65 },
    { "seq": 3, "code": "CTG", "arrivalOffsetMin": 240, "departureOffsetMin": 245 }
  ],
  "coachLayout": [ { "code": "A", "class": "SNIGDHA", "seats": ["1A","1B","..."] } ],
  "fares": [ { "fromSeq": 1, "toSeq": 2, "class": "SNIGDHA", "amountMinor": 65000 } ],
  "salesWindow": { "opensAt": ISODate("..."), "closesAt": ISODate("...") },
  "soldSeats": 0,
  "createdAt": ISODate("...")
}
```

- `stops` and `coachLayout` are **snapshots** (BR-005/014): later route/train edits never mutate published journeys.
- `fares` embedded (BR-056): bounded `k*(k-1)/2` rows; computed once at publish.
- `serviceDate` = origin-local date at UTC midnight (MQ-021).

Indexes:
- **unique `(trainId, serviceDate)`** — BR-012, prevents double-scheduling the same train on the same date (calendar-level half of the constraint; overlapping window across dates checked at write time in service logic, BR-012).
- `(status, serviceDate)` — dashboard/queries.
- `(routeId, serviceDate)` — search by corridor.

### 3.5 `seatLegs` — segment occupancy (the critical collection)

One document = **one seat occupied on one leg of one journey**:

```json
{
  "_id": ObjectId("..."),
  "journeyId": ObjectId("..."),
  "coachCode": "B",
  "seatNo": "B12",
  "legSeq": 2,
  "fromSeq": 1,
  "toSeq": 3,
  "bookingId": ObjectId("..."),
  "state": "HELD | CONFIRMED",
  "expiresAt": ISODate("2027-01-10T12:10:00Z"),
  "createdAt": ISODate("...")
}
```

Indexes:

| Index | Keys | Type | Purpose |
| --- | --- | --- | --- |
| `uniq_leg` | `journeyId, coachCode, seatNo, legSeq` | **unique** | Atomicity anchor (BR-030) |
| `by_leg` | `journeyId, legSeq, coachCode, seatNo` | non-unique | Availability read: "who occupies leg L" (doc 03 §5.3) |
| `by_seat` | `journeyId, coachCode, seatNo, legSeq` | non-unique(=unique prefix reuse) | Reconstruct intervals of one seat |
| `by_booking` | `bookingId` | non-unique | Release/confirm all legs of a booking |
| `live_expiry` | `expiresAt` | non-unique, `partialFilterExpression: { state: "HELD" }` | Sweeper scan (BR-033) |

`state` is derived from the owning booking at write time; legs of a booking are always the same `fromSeq/toSeq` interval (denormalized for cheap overlap inspection and audit).

### 3.6 `bookings`

```json
{
  "_id": ObjectId("..."),
  "pnr": "RXP8F3K2",
  "idempotencyKey": "c9f0...",
  "journeyId": ObjectId("..."),
  "serviceDate": ISODate("2027-01-15T00:00:00Z"),
  "od": { "fromSeq": 1, "toSeq": 3, "fromCode": "DHK", "toCode": "CTG" },
  "userId": ObjectId("..."),
  "status": "PENDING_PAYMENT",
  "holdExpiresAt": ISODate("2027-01-10T12:10:00Z"),
  "seats": [ { "coachCode": "B", "seatNo": "B12" } ],
  "passengers": [
    { "name": "Rahim Uddin", "nid": "123...", "age": 34, "seatNo": "B12" }
  ],
  "fare": { "amountMinor": 130000, "currency": "BDT" },
  "refundedMinor": 0,
  "version": 0,
  "createdAt": ISODate("..."),
  "updatedAt": ISODate("...")
}
```

Indexes:
- **unique `pnr`** (sparse/generated server-side)
- **unique `idempotencyKey`** (sparse, TTL 24 h — §7)
- `(userId, createdAt desc)` — "my bookings"
- `(journeyId, status)` — trip manifests, oversight (PM-014/043)
- `(status, holdExpiresAt)` partial on `PENDING_PAYMENT` — expiry sweeper

Validation: `od.fromSeq < od.toSeq` (BR-020), `passengers.length == seats.length`, `status` enum, `fare.amountMinor` int64 ≥ 0, money always integer minor units.

### 3.7 `payments`

```json
{
  "_id": ObjectId("..."),
  "bookingId": ObjectId("..."),
  "amountMinor": 130000,
  "currency": "BDT",
  "status": "INITIATED | AWAITING_GATEWAY | VERIFIED_SUCCESS | VERIFIED_FAILED | CANCELLED_BY_PAYER | UNKNOWN | AMOUNT_MISMATCH",
  "sessionId": "sslcz_session_abc",
  "gatewayTxnId": "TRX123",
  "verifiedAmountMinor": 130000,
  "callbacks": [
    { "at": ISODate("..."), "kind": "IPN", "digest": "sha256:...", "accepted": true }
  ],
  "reconciliation": { "attempts": 2, "nextAt": ISODate("...") },
  "createdAt": ISODate("..."), "updatedAt": ISODate("...")
}
```

Indexes:
- **unique `gatewayTxnId`** (sparse) — BR-053 duplicate-IPN defense
- **unique `bookingId`** — 1 payment per booking (MVP)
- `(status, reconciliation.nextAt)` partial — reconciliation job (BR-055)

`callbacks[]` stores a digest of each callback for audit/idempotency without replaying payloads (no PANs ever stored, PM-032).

### 3.8 `refunds`

`{ _id, paymentId, bookingId, amountMinor, status: PENDING|CONFIRMED|FAILED, reason, actor: {userId, role}, attemptCount, nextRetryAt, gatewayRefundId (sparse unique), createdAt }`

Indexes: unique partial `gatewayRefundId`; `(status, nextRetryAt)` for retry job (BR-064); invariant enforced in service **and** by a pre-update check: `SUM(refunds) ≤ payments.amountMinor` (BR-065).

### 3.9 `users`, `sessions`, `auditLogs`, `jobs`, `idempotencyKeys`

- **`users`**: `email` **unique** (case-folded), `passwordHash`, `name`, `role: PASSENGER|SUPPORT|ADMIN`, `status: ACTIVE|SUSPENDED|UNVERIFIED`, `phone?`. Indexes: unique `email`, `(role, status)` for admin lists.
- **`sessions`**: `token` **unique**, `userId`, `expiresAt`, `ip`, `userAgent`. Index: unique `token` + **TTL on `expiresAt`** (native session expiry).
- **`auditLogs`**: `actorId`, `actorRole`, `action`, `target {type, id}`, `reason?`, `requestId`, `at`. Append-only; indexes `(target.type, target.id, at)`, `(actorId, at)`; retention §7.
- **`jobs`**: `type`, `payload`, `runAt`, `leaseUntil`, `state: PENDING|RUNNING|DONE|FAILED`, `attempts`, `lastError`. Index: `(state, runAt)` + `(state, leaseUntil)` partial `RUNNING` (lease recovery).
- **`idempotencyKeys`**: `key` **unique**, `requestHash`, `responseSnapshot`, `expiresAt` **TTL** (BR-035).

## 4. Validation strategy at the data layer

Per `ADR-0004`, **business validation happens at the HTTP boundary (Zod) and in services (domain rules)**. The data layer enforces *constraints*, not business flows:

| Layer | Enforced here |
| --- | --- |
| MongoDB | uniqueness, enums via partial/unique indexes where cheap, required refs on hot paths, `int64` money fields, `fromSeq < toSeq` |
| Service (domain) | overlap legality, policy windows, fare math, state transitions (BR-040) |
| Zod boundary | shape/types/lengths of every request |

Optional `$jsonSchema` **type sanity** (string/number/enum) may be attached to `seatLegs`, `bookings`, `payments` as a catastrophic-failure guard — it must not duplicate business rules (would violate `ADR-0003`'s single-validation-layer decision).

## 5. Concurrency-safe seat allocation for overlapping segments

### 5.1 Why a "simple" unique index is NOT sufficient

The requirement is **non-overlapping intervals**, not row uniqueness. Counterexamples:

| Proposed constraint | Counterexample | Verdict |
| --- | --- | --- |
| unique `(journey, coach, seat, fromSeq, toSeq)` | `[1,3)` and `[2,4)` are different tuples yet overlap on leg 2 | ❌ does not prevent overlap |
| unique `(journey, coach, seat, fromSeq)` | `[1,3)` and `[2,4)` have different `fromSeq` | ❌ |
| unique `(journey, coach, seat)` | One row per seat would forbid the *legal* back-to-back case P-1 `[1,3)` + P-2 `[3,5)` | ❌ over-blocks (doc 03 §5.2) |
| Partial index with a time predicate | MongoDB cannot express "no other document with `expiresAt > now`" inside an index definition; predicates compare the *new* row against nothing | ❌ impossible |
| `upsert` with an overlap-negating filter, no index | Concurrent upserts may both insert (upsert does not guarantee uniqueness without an index) | ❌ race remains |

**Chosen resolution — discrete expansion:** an interval `[i,j)` is *defined* as the set of legs `i…j-1` (BR-023). Occupancy is materialized as one row per leg, and uniqueness is imposed on the **discrete** unit:

```
unique (journeyId, coachCode, seatNo, legSeq)
```

**Correctness argument.** Two OD bookings on the same seat overlap ⇔ they share at least one leg (intervals are unions of legs). If they share leg `L`, both documents contain `(journeyId, coachCode, seatNo, L)`, so the unique index rejects the second insert. Non-overlapping bookings share no leg → no key collision → both accepted. The index therefore enforces exactly the segment-overlap law, because the domain discretized time into legs at design time (leg count ≈ stops−1, small and known).

### 5.2 Alternatives considered

| Approach | How it prevents overlap | Trade-offs |
| --- | --- | --- |
| **A. Leg rows + unique index (chosen)** | Unique per discrete leg; DB arbitrates | Needs multi-doc transaction for multi-leg/multi-seat bookings; leg rows ≈ seats × legs (bounded: e.g. 400 seats × 9 legs ≈ 3.6 k rows/journey) |
| B. One document per seat, `occupancy[]` array, conditional `findOneAndUpdate` with `$nor/$elemMatch` overlap filter | Document-level atomicity; filter asserts "no live overlap" at write time | Write contention on popular seats (single-doc hotspot), unbounded array churn, availability queries become `$elemMatch` scans, multi-seat bookings still need a transaction, and upsert races still want a backing unique index |
| C. Optimistic `version` on a seat document with CAS | Detects lost update only — version changes are not overlap-aware | ❌ does not encode interval semantics |
| D. Advisory lock / Redis lock per seat | Serializes writers | New infrastructure (AGENTS 7), lock expiry vs payment expiry coupling, still needs durable arbiter after crash |
| E. Interval arithmetic in the application with no DB guard | Relies on read-modify-write | ❌ last-writer-wins under concurrency — rejected outright (BR-030: DB is the authority) |

### 5.3 Allocation protocol (transaction + conditional updates)

**Create (BR-030/036):**
1. Advisory read: compute free seats for `[i,j)` via `by_leg` index → candidate list (UX only).
2. `startSession()` → transaction.
3. Insert `seatLegs` rows: one per leg, per requested seat, `state: HELD`, `expiresAt = now + TTL`.
4. Insert `bookings` (`PENDING_PAYMENT`, `holdExpiresAt`, unique `pnr`, unique `idempotencyKey`).
5. Commit. **Duplicate-key on `uniq_leg` → abort the transaction, no document survives**, respond `409 SEAT_TAKEN` with a fresh candidate read (WF-004 F2). The index — not application logic — is what makes concurrent submissions safe.
6. Idempotent retry: if the client retries with the same `idempotencyKey`, the unique index on `bookings.idempotencyKey` returns the original PNR instead of allocating again (BR-035).

**Confirm (BR-041/050), a conditional update:**
```
bookings:  findOneAndUpdate(
             { _id, status: "PENDING_PAYMENT", holdExpiresAt: { $gt: now } },
             { $set: { status: "CONFIRMED" }, $inc: { version: 1 } })
           → if no match: someone expired/cancelled it → abort
seatLegs:  updateMany({ bookingId, state: "HELD" },
                      { $set: { state: "CONFIRMED" }, $unset: { expiresAt: 1 } })
```
Both writes run in one transaction. The `status`+`holdExpiresAt` filter is the **conditional update**: a stale payment confirmation cannot resurrect an expired booking, because the predicate is evaluated against current stored state at write time.

**Cancel/release (BR-042):** transaction = `bookings` `CONFIRMED/CANCEL_REQUESTED → CANCELLED` (conditional on expected status) + `deleteMany({ bookingId })`. Release and status change are atomic; a crash cannot free seats twice or leave orphaned legs.

**Why conditional updates matter here:** every transition is expressed as *filter on current state → mutate*, so concurrent actors (payment callback vs sweeper vs support agent) race on a single predicate; exactly one wins, the others match zero documents and follow their failure path (BR-040, E-07/E-17).

### 5.4 Time source and clock skew

`now` for all expiry predicates comes from a single configured clock (`src/lib/config`), and writes use `$currentDate` where the server clock is authoritative. Availability reads and writes must not mix clock sources (would produce phantom-free or phantom-held seats).

## 6. Temporary booking expiration — why application logic must validate it

### 6.1 Mechanism

- Legs created for a booking are `HELD` with `expiresAt` = `holdExpiresAt` (default 10 min, MQ-008).
- **Lazy check (authoritative):** every path that reads, confirms, cancels, or reuses an allocation first evaluates `expiresAt > now` / `status = PENDING_PAYMENT` in its filter. An expired hold behaves as `EXPIRED` everywhere even if the rows still exist.
- **Eager sweeper (efficiency):** job every 30 s — for each booking with `status = PENDING_PAYMENT` and `holdExpiresAt < now`, run the release transaction (status → `EXPIRED`, legs deleted).
- **Reconciliation safety net (BR-052):** before sweeping, the sweeper skips bookings whose payment is `AWAITING_GATEWAY` with `nextAt` in the future (late IPN window) → those go to `UNKNOWN`/manual resolution, never silent release.

### 6.2 Why a database-level mechanism alone is insufficient

| Attempt | Why it fails |
| --- | --- |
| **TTL index on `seatLegs.expiresAt`** | (a) TTL monitor runs ≈ every 60 s → up to a minute of wrongly "occupied" seats (availability lies); (b) TTL deletes by date only — it **cannot condition on the owning booking's status or payment state** (BR-052): it would silently free seats that a just-verified IPN is about to confirm; (c) deletion alone leaves the booking stuck in `PENDING_PAYMENT` — status transition, audit, and payment decision require the application anyway; (d) TTL cannot be paused during reconciliation |
| **Unique index with a time predicate** | Not expressible — an index cannot compare the candidate row's time against other rows' times (§5.1) |
| **DB trigger/eventual consistency** | MongoDB has no transactional triggers; anything equivalent is an application job |
| **"Expiry checked only when listing availability"** | A row still present marks the seat taken in any direct allocation attempt; expiry must be re-validated *inside the same predicate that writes or claims* the seat, otherwise a claim can succeed on a stale hold |

**Conclusion:** expiration is a *domain state transition* (BR-032/033) with payment-side consequences, not a storage housekeeping detail. The DB provides durable timestamps, indexes to find candidates fast, and atomic conditional writes; **application logic decides whether a hold has expired, whether it may be released, and what the booking becomes** — and that decision must be re-validated on every use (E-18: even if the sweeper is dead, lazy validation keeps the invariant).

### 6.3 Expiry interaction with late payment (BR-052)

```
IPN arrives after holdExpiresAt
  → confirm-predicate fails (no match)
  → payment marked per verification: amount OK but booking expired
  → NEVER auto-confirm, NEVER auto-release: state = UNKNOWN/flagged (AMOUNT_MISMATCH-like freeze)
  → Support resolves (PM-014); audit entry; both bookings' legs are locked meanwhile (BR-055)
```

## 7. Data lifecycle & retention

| Collection | Retention | Mechanism | Notes |
| --- | --- | --- | --- |
| `sessions` | 30 d idle, absolute 90 d | **TTL index** on `expiresAt` | logout-all = delete by `userId` |
| `idempotencyKeys` | 24 h | **TTL** | request/response replay window only |
| `jobs` | 7 d after `DONE/FAILED` | TTL | history for debugging |
| `seatLegs` | life of journey; deleted on cancel/expire; archived after completion | lifecycle job on `COMPLETED` | after completion, legs are historical fact — archive, don't mix with live inventory |
| `bookings` | kept for statutory/audit period (proposed 5 y), passenger PII minimized | soft archive + PII anonymization after `journey + X` | X and statute = MQ-048 |
| `payments`/`refunds` | 5 y (financial records) | archive collection, no PII/PAN | never store card data (PM-032) |
| `auditLogs` | 2 y | TTL or periodic export | MQ-049: audit retention required? |
| `journeys`, `stations`, `routes`, `trains` | indefinite | none | master data; superseded routes kept as versions (BR-005) |
| `users` | kept until deletion request | soft-delete `SUSPENDED/ANONYMIZED` | MQ-050: deletion/right-to-erasure policy |
| Search/query logs | 90 d | TTL | operational analytics (MQ-045) |

Operational: daily backups + point-in-time oplog (SC-004 replica set); archive collections live in the same cluster but in separate namespaces; growth drivers are `seatLegs` (~seats × legs × journeys) and `bookings` — partitioned/archived by `journeyId` when volume demands (no sharding planned for MVP).

## 8. Open requirements (MQ)

Carried: MQ-002 (fare rules), MQ-003 (cancellation policy), MQ-008 (hold TTL), MQ-010 (late IPN), MQ-011 (reconciliation cadence), MQ-018 (capacity changes), MQ-021 (timezones), MQ-041 (migration tooling), MQ-044 (SSLCommerz contract), SC-004 (replica set).
New: **MQ-048** PII retention/anonymization period · **MQ-049** audit-log retention requirement · **MQ-050** user deletion/erasure policy · **MQ-051** seat-leg archive volume projections · **MQ-052** whether `soldSeats` denormalizer on `journeys` is needed for search performance (maintain with the same transaction, or derive).
