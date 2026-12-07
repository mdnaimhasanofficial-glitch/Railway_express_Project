# Transaction Strategy — Mongoose

Sources: [`docs/05-database-design.md`](../05-database-design.md) §5.3 (allocation protocol), [`docs/adr/ADR-0003-mongodb-access.md`](../adr/ADR-0003-mongodb-access.md) (#4/#5 replica set, compensation), [`docs/03-domain-rules.md`](../03-domain-rules.md) (BR-036/040/041/042/052), [`docs/features/foundation.md`](../features/foundation.md) §4 (SC-004).

## 1. Why transactions exist here

Two invariants span documents and must be atomic (doc 05 §5.3):

| Flow | Documents touched | BR |
| --- | --- | --- |
| Create hold | `seatLegs` rows (one per leg × seat) + `bookings` insert | BR-036 multi-leg all-or-nothing |
| Confirm | `bookings` conditional status change + `seatLegs` state change | BR-041/050 |
| Cancel/release | `bookings` conditional status change + `seatLegs` delete | BR-042 |

Prerequisite: **replica set** (SC-004) — single-node RS locally (docker commands, foundation §4); `connectDatabase()` verifies `hello.setName` at boot and exits loudly without it.

Single-document operations (station create, session touch, job lease) are atomic by themselves — **no session**.

## 2. Mongoose mechanics

```ts
const session = await mongoose.startSession();
try {
  await session.withTransaction(async () => {
    // every write in this callback carries { session }
    await SeatLeg.insertMany(rows, { session });
    await Booking.create([booking], { session });
  });
} finally {
  session.endSession();
}
```

- `session.withTransaction(fn)` (driver API): commits when `fn` resolves, **aborts when it throws**, and auto-retries the callback on `TransientTransactionError` (write conflicts, primary election). Never hand-roll `commitTransaction`/`abortTransaction` around `fn`.
- Pass `{ session }` to `Model.create`, `insertMany`, `save`, `findOneAndUpdate`, `deleteMany`, and raw aggregation `options.session`.
- Keep the callback minimal: no HTTP calls, no gateway calls, no queue publishes, no `populate()` — the transaction window is measured in milliseconds.

## 3. The three flows (contract: doc 05 §5.3)

### Create — hold seats + booking (BR-030/036)

1. Advisory read (no session): free seats for `[i,j)` via `by_leg` → candidates (UX only).
2. Inside `withTransaction`: insert `seatLegs` rows (`state: 'HELD'`, `expiresAt = now + TTL`) → insert `bookings` (`PENDING_PAYMENT`, unique `pnr`, unique `idempotencyKey`).
3. Duplicate-key on `uniq_leg` → the thrown error aborts the transaction; **no document survives** → map to `409 SEAT_TAKEN` with a fresh candidate read. The index, not application logic, makes concurrent submissions safe.
4. Idempotent retry (BR-035): same `idempotencyKey` → E11000 on `bookings.idempotencyKey` → fetch and return the original PNR instead of allocating again.

### Confirm — conditional update (BR-041/050)

```ts
const booking = await Booking.findOneAndUpdate(
  { _id: bookingId, status: 'PENDING_PAYMENT', holdExpiresAt: { $gt: now } },
  { $set: { status: 'CONFIRMED' }, $inc: { version: 1 } },
  { session, new: true },
);
if (booking === null) {
  // hold expired or already transitioned — someone else won (BR-040): abort path
}
await SeatLeg.updateMany(
  { bookingId, state: 'HELD' },
  { $set: { state: 'CONFIRMED' }, $unset: { expiresAt: 1 } },
  { session },
);
```

The `status` + `holdExpiresAt` predicate **is** the safety: a stale payment callback cannot resurrect an expired booking, because the filter is evaluated against current stored state at write time.

### Cancel/release — atomic status change + release (BR-042)

```ts
await Booking.findOneAndUpdate(
  { _id: bookingId, status: { $in: ['CONFIRMED', 'CANCEL_REQUESTED'] } },
  { $set: { status: 'CANCELLED' }, $inc: { version: 1 } },
  { session },
);
await SeatLeg.deleteMany({ bookingId }, { session });
```

Crash between the two writes is impossible to observe: release and status change commit together — no double-free, no orphaned legs.

## 4. Rules of use

| Rule | Why |
| --- | --- |
| Transactions are short-lived | Contention on hot seats: long transactions hold locks and cause `TransientTransactionError` storms — retry budget belongs to `withTransaction`, not custom loops |
| Never span I/O boundaries | Gateway HTTP, SMTP, queue publishes happen **outside** the transaction; only DB calls carry `session` |
| One clock for expiry | `now` for every `expiresAt`/`holdExpiresAt` predicate comes from one configured clock; availability reads/writes must not mix clock sources (doc 05 §5.4) |
| Conditional updates only | Every transition is `filter on expected current state → mutate` inside the session (BR-040); concurrent actors race on one predicate, exactly one wins |
| Lazy expiry is authoritative | Expiry is re-checked inside every claim/confirm/cancel predicate — even if the sweeper is dead, the invariant holds (doc 05 §6.1/E-18); the sweeper job (every 30 s; candidates via the partial `bookings(status, holdExpiresAt)` index) is efficiency only |
| Late IPN never auto-decides | Confirm-predicate fails after `holdExpiresAt` → payment `UNKNOWN`/flagged, never auto-confirm, never auto-release (BR-052) — support resolves (PM-014) |
| No cross-module sessions | A module owns its writes inside one transaction; cross-module coordination goes through the owning module's public interface (module boundary, docs/README) |

## 5. Fallback when transactions are unavailable

ADR-0003 #5: if a deployment cannot run transactions, compensate — delete the just-inserted `seatLegs` rows when the `bookings` insert fails (each leg insert is independently constrained by `uniq_leg`, so deletion is safe). This is a documented degradation path, not the default: local dev and prod both run a replica set (SC-004), and boot refuses to start without one.

## 6. Testing

- Integration tests run against the local single-node RS (foundation §4); they **auto-skip** when none is reachable (R6) — pattern already in `api/tests/shared/db/database.test.ts`.
- Allocation tests must cover: concurrent create on the same seat → exactly one `409 SEAT_TAKEN`; confirm on expired hold → no match; cancel releases legs atomically (happy path, validation failure, authorization failure — AGENTS 6).
