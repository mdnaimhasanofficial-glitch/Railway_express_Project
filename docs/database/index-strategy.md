# Index Strategy

Sources: [`docs/05-database-design.md`](../05-database-design.md) §3 (index inventory), [`docs/adr/ADR-0003-mongodb-access.md`](../adr/ADR-0003-mongodb-access.md) (uniqueness authority, duplicate-key mapping), [`docs/03-domain-rules.md`](../03-domain-rules.md) (BR-030).
Indexes are declared **next to the schema that owns the collection** — `schema.index(...)` in `src/modules/<feature>/<feature>.model.ts` (ADR-0003 #6). The logical rationale for each index is doc 05 §3; this file carries the Mongoose declarations and operating rules.

## 1. Principles

1. **The unique index is the concurrency authority** (BR-030, ADR-0003 #3): application-level availability checks are UX only. A duplicate-key error (E11000) is mapped to `409 Conflict` at the repository — never swallowed, never retried blindly.
2. **One declaration site per index** — the owning model file. Repositories and services never create or hint indexes.
3. **Mongoose `autoIndex`**: on by default (dev convenience). Production runs with `autoIndex: false`; indexes are built deliberately via a deploy/migration step using `Model.syncIndexes()` (drops what drifted, creates what's missing — tooling: MQ-041).
4. **TTL is housekeeping, not domain logic** — only for `sessions`, `idempotencyKeys`, `jobs`. Seat-hold expiry must *never* use a TTL index (doc 05 §6.2: TTL cannot condition on booking/payment state, runs ≈60 s late, leaves bookings stuck) → [transaction-strategy.md](./transaction-strategy.md) + sweeper job.
5. **Monitor**: run `explain('executionStats')` on the availability read (`by_leg`) and the sweeper scans after any plan change; an unexplained COLLSCAN on `seatLegs` is a defect.

## 2. Inventory

### `stations`

```ts
stationSchema.index({ code: 1 }, { unique: true });
stationSchema.index({ name: 'text', city: 'text' }); // station search (or API-cached list, doc 05 §3.1)
```

### `routes`

```ts
routeSchema.index({ code: 1, direction: 1, version: 1 }, { unique: true });
routeSchema.index({ 'routeStops.stationId': 1 }); // multikey: routes-through-station
```

### `trains`

```ts
trainSchema.index({ number: 1 }, { unique: true });
trainSchema.index({ 'coachLayout.class': 1 }); // multikey: filter by offering
```

### `journeys`

```ts
journeySchema.index({ trainId: 1, serviceDate: 1 }, { unique: true }); // BR-012 — no double-scheduling
journeySchema.index({ status: 1, serviceDate: 1 });   // dashboard/queries
journeySchema.index({ routeId: 1, serviceDate: 1 });  // search by corridor
```

Calendar-level half of BR-012; overlapping windows across dates are checked at write time in service logic.

### `seatLegs` — the critical collection

```ts
// uniq_leg — THE atomicity anchor (BR-030). One seat cannot be sold on one leg twice.
seatLegSchema.index(
  { journeyId: 1, coachCode: 1, seatNo: 1, legSeq: 1 },
  { unique: true },
);
// by_leg — availability read: "who occupies leg L" (doc 03 §5.3)
seatLegSchema.index({ journeyId: 1, legSeq: 1, coachCode: 1, seatNo: 1 });
// by_seat — key order of uniq_leg already covers "reconstruct intervals of one seat"; reuse it, no second index
// by_booking — release/confirm all legs of a booking
seatLegSchema.index({ bookingId: 1 });
// live_expiry — sweeper scan (BR-033); partial so only live holds are indexed
seatLegSchema.index(
  { expiresAt: 1 },
  { partialFilterExpression: { state: 'HELD' } },
);
```

Correctness note (doc 05 §5.1): intervals are discretized into legs, so uniqueness on the discrete key `(journeyId, coachCode, seatNo, legSeq)` enforces exactly the non-overlap law (BR-023) — no application arbitration.

### `bookings`

```ts
bookingSchema.index({ pnr: 1 }, { unique: true, sparse: true });
bookingSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true }); // BR-035 retry window — TTL lives on idempotencyKeys.expiresAt (§7), not here
bookingSchema.index({ userId: 1, createdAt: -1 });   // "my bookings"
bookingSchema.index({ journeyId: 1, status: 1 });    // manifests, oversight (PM-014/043)
bookingSchema.index(
  { status: 1, holdExpiresAt: 1 },
  { partialFilterExpression: { status: 'PENDING_PAYMENT' } }, // expiry sweeper candidates
);
```

### `payments`

```ts
paymentSchema.index({ gatewayTxnId: 1 }, { unique: true, sparse: true }); // BR-053 duplicate-IPN defense
paymentSchema.index({ bookingId: 1 }, { unique: true });                  // 1 payment per booking (MVP)
paymentSchema.index(
  { status: 1, 'reconciliation.nextAt': 1 },
  { partialFilterExpression: { status: { $in: ['AWAITING_GATEWAY', 'UNKNOWN'] } } }, // reconciliation job (BR-055)
);
```

### `refunds`

```ts
refundSchema.index({ gatewayRefundId: 1 }, { unique: true, sparse: true });
refundSchema.index({ status: 1, nextRetryAt: 1 }); // retry job (BR-064)
```

### `users`, `sessions`, `auditLogs`, `jobs`, `idempotencyKeys`

```ts
userSchema.index({ email: 1 }, { unique: true });   // schema lowercases first — index sees folded key
userSchema.index({ role: 1, status: 1 });           // admin lists

sessionSchema.index({ token: 1 }, { unique: true });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // native session expiry (doc 05 §7)

auditLogSchema.index({ 'target.type': 1, 'target.id': 1, at: -1 });
auditLogSchema.index({ actorId: 1, at: -1 });

jobSchema.index({ state: 1, runAt: 1 }); // due jobs
jobSchema.index(
  { state: 1, leaseUntil: 1 },
  { partialFilterExpression: { state: 'RUNNING' } }, // lease recovery
);
jobSchema.index({ finishedAt: 1 }, { expireAfterSeconds: 7 * 24 * 3600 }); // retain 7 d after terminal (doc 05 §7)

idempotencyKeySchema.index({ key: 1 }, { unique: true });
idempotencyKeySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // 24 h replay window (BR-035)
```

## 3. Operating rules

| Rule | Detail |
| --- | --- |
| Duplicate-key handling | Catch E11000 (`MongoServerError`, `code === 11000`) at the repository; use `keyPattern`/`keyValue` to name the field; translate per index: `uniq_leg` → `409 SEAT_TAKEN`, `bookings.idempotencyKey` → replay original response (BR-035), `payments.bookingId` → `409` |
| Index changes | Any key/order change = migration step with `syncIndexes()` before deploy; never rely on `autoIndex` in production |
| Build cost | `seatLegs` volume ≈ seats × legs × journeys — build indexes out of band when the collection is already large |
| Multikey limits | One array path per compound index (MongoDB): `routeStops.stationId` and `coachLayout.class` stay in separate indexes; never index two parallel arrays together |
| TTL granularity | TTL monitor runs ≈ every 60 s — acceptable for session/idempotency housekeeping, unacceptable for seat availability (hence rule 4) |
| Text index | One per collection (`stations`); station search may move to an API-cached list instead (doc 05 §3.1) |
