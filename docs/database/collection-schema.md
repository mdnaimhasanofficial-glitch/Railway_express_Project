# Collection Schemas — Mongoose

Sources: [`docs/05-database-design.md`](../05-database-design.md) §3 (field contract), [`docs/03-domain-rules.md`](../03-domain-rules.md) (BR-*).
Field names are the contract from doc 05, expressed as Mongoose schemas. **Index declarations are deliberately absent — every index lives in [index-strategy.md](./index-strategy.md).** Rationale for any decision is in doc 05; this file only carries the Mongoose shape.

Conventions (see [database-design.md](./database-design.md) §3): explicit `collection` name, `timestamps: true`, module-local types in code — snippets omit generics for readability.

## `stations`

```ts
const stationSchema = new Schema(
  {
    code: { type: String, required: true, uppercase: true, match: /^[A-Z]{2,5}$/, immutable: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    city: { type: String, required: true, trim: true, maxlength: 120 },
    timezone: { type: String, required: true }, // IANA (MQ-021)
  },
  { collection: 'stations', timestamps: true },
);
```

## `routes`

```ts
const routeStopSchema = new Schema(
  {
    seq: { type: Number, required: true }, // dense 1..k
    stationId: { type: Schema.Types.ObjectId, ref: 'Station', required: true },
    code: { type: String, required: true }, // denormalized for display
    arrivalOffsetMin: { type: Number }, // null at origin
    departureOffsetMin: { type: Number, required: true },
    dwellMin: { type: Number, required: true },
  },
  { _id: false },
);

const routeSchema = new Schema(
  {
    code: { type: String, required: true },
    direction: { type: String, enum: ['UP', 'DOWN'], required: true },
    version: { type: Number, required: true }, // monotonic (BR-005)
    routeStops: { type: [routeStopSchema] },
  },
  { collection: 'routes', timestamps: true },
);
// array-level constraint via schema validate: seq dense & unique, stationId unique,
// arrivalOffsetMin < departureOffsetMin, offsets monotonic (BR-003)
```

## `trains`

```ts
const seatDefSchema = new Schema(
  {
    seatNo: { type: String, required: true },
    type: { type: String, enum: ['WINDOW', 'AISLE', 'MIDDLE'], required: true },
    deck: { type: String },
  },
  { _id: false },
);

const coachSchema = new Schema(
  {
    code: { type: String, required: true }, // unique within train
    class: { type: String, required: true, enum: COACH_CLASSES }, // allowed set: MQ-024 (open)
    seatSeqStart: { type: Number, required: true },
    seats: { type: [seatDefSchema], required: true }, // unique seatNo within coach
  },
  { _id: false },
);

const trainSchema = new Schema(
  {
    number: { type: String, required: true, immutable: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    coachLayout: { type: [coachSchema] }, // bounds: max coaches/seats (BR-013) — schema validate
    active: { type: Boolean, default: true }, // soft delete only
  },
  { collection: 'trains', timestamps: true },
);
```

## `journeys` — the inventory scope

```ts
const stopSnapshotSchema = new Schema(
  {
    seq: { type: Number, required: true },
    code: { type: String, required: true },
    arrivalOffsetMin: { type: Number },
    departureOffsetMin: { type: Number, required: true },
  },
  { _id: false },
);

const journeyCoachSchema = new Schema(
  {
    code: { type: String, required: true },
    class: { type: String, required: true },
    seats: { type: [String], required: true }, // seatNo strings — snapshot
  },
  { _id: false },
);

const fareSchema = new Schema(
  {
    fromSeq: { type: Number, required: true },
    toSeq: { type: Number, required: true },
    class: { type: String, required: true },
    amountMinor: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const journeySchema = new Schema(
  {
    trainId: { type: Schema.Types.ObjectId, ref: 'Train', required: true },
    trainNumber: { type: String, required: true },
    routeId: { type: Schema.Types.ObjectId, ref: 'Route', required: true },
    routeVersion: { type: Number, required: true },
    serviceDate: { type: Date, required: true }, // origin-local date at UTC midnight (MQ-021)
    status: {
      type: String,
      enum: ['SCHEDULED', 'SALES_OPEN', 'CLOSED', 'DEPARTED', 'COMPLETED', 'CANCELLED'],
      default: 'SCHEDULED',
    },
    stops: { type: [stopSnapshotSchema], immutable: true }, // snapshot (BR-005/014)
    coachLayout: { type: [journeyCoachSchema], immutable: true }, // snapshot (BR-005/014)
    fares: { type: [fareSchema], immutable: true }, // computed once at publish (BR-056)
    salesWindow: {
      opensAt: { type: Date },
      closesAt: { type: Date },
    },
    soldSeats: { type: Number, default: 0 }, // denormalizer — open question MQ-052
  },
  { collection: 'journeys', timestamps: true },
);
```

## `seatLegs` — segment occupancy (the critical collection)

One document = one seat occupied on one leg of one journey (doc 05 §3.5).

```ts
const seatLegSchema = new Schema(
  {
    journeyId: { type: Schema.Types.ObjectId, ref: 'Journey', required: true },
    coachCode: { type: String, required: true },
    seatNo: { type: String, required: true },
    legSeq: { type: Number, required: true },
    fromSeq: { type: Number, required: true }, // denormalized interval — always the
    toSeq: { type: Number, required: true },   // owning booking's leg range (audit, overlap inspection)
    bookingId: { type: Schema.Types.ObjectId, ref: 'Booking', required: true },
    state: { type: String, enum: ['HELD', 'CONFIRMED'], required: true },
    expiresAt: { type: Date }, // set when HELD; $unset on confirm
  },
  { collection: 'seatLegs', timestamps: true },
);
```

`state` is derived from the owning booking at write time — never computed by readers.

## `bookings`

```ts
const passengerSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    nid: { type: String, required: true },
    age: { type: Number, required: true, min: 0, max: 130 },
    seatNo: { type: String, required: true },
  },
  { _id: false },
);

const bookingSchema = new Schema(
  {
    pnr: { type: String, required: true }, // generated server-side
    idempotencyKey: { type: String, required: true },
    journeyId: { type: Schema.Types.ObjectId, ref: 'Journey', required: true },
    serviceDate: { type: Date, required: true }, // snapshot (doc 05 §1)
    od: {
      fromSeq: { type: Number, required: true },
      toSeq: { type: Number, required: true }, // fromSeq < toSeq (BR-020)
      fromCode: { type: String, required: true },
      toCode: { type: String, required: true },
    },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: {
      type: String,
      enum: ['PENDING_PAYMENT', 'CONFIRMED', 'CANCEL_REQUESTED', 'CANCELLED', 'EXPIRED'],
      default: 'PENDING_PAYMENT',
    }, // statuses referenced in doc 05 §3.6/§5.3/§6.1 — extend only via feature doc
    holdExpiresAt: { type: Date },
    seats: { type: [{ coachCode: String, seatNo: String }], required: true },
    passengers: { type: [passengerSchema], required: true }, // length == seats.length (service rule)
    fare: {
      amountMinor: { type: Number, required: true, min: 0 },
      currency: { type: String, default: 'BDT' },
    },
    refundedMinor: { type: Number, default: 0, min: 0 },
    version: { type: Number, default: 0 }, // optimistic concurrency (BR-040)
  },
  { collection: 'bookings', timestamps: true },
);
```

## `payments`

```ts
const paymentSchema = new Schema(
  {
    bookingId: { type: Schema.Types.ObjectId, ref: 'Booking', required: true },
    amountMinor: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'BDT' },
    status: {
      type: String,
      enum: [
        'INITIATED',
        'AWAITING_GATEWAY',
        'VERIFIED_SUCCESS',
        'VERIFIED_FAILED',
        'CANCELLED_BY_PAYER',
        'UNKNOWN',
        'AMOUNT_MISMATCH',
      ],
      required: true,
    },
    sessionId: { type: String }, // gateway session (e.g. sslcz_session_*)
    gatewayTxnId: { type: String },
    verifiedAmountMinor: { type: Number, min: 0 },
    callbacks: [
      new Schema(
        {
          at: { type: Date, required: true },
          kind: { type: String, required: true }, // IPN etc.
          digest: { type: String, required: true }, // sha256 of payload — no raw payloads, no PANs (PM-032)
          accepted: { type: Boolean, required: true },
        },
        { _id: false },
      ),
    ],
    reconciliation: {
      attempts: { type: Number, default: 0 },
      nextAt: { type: Date },
    },
  },
  { collection: 'payments', timestamps: true },
);
```

## `refunds`

```ts
const refundSchema = new Schema(
  {
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', required: true },
    bookingId: { type: Schema.Types.ObjectId, ref: 'Booking', required: true },
    amountMinor: { type: Number, required: true, min: 0 },
    status: { type: String, enum: ['PENDING', 'CONFIRMED', 'FAILED'], required: true },
    reason: { type: String },
    actor: {
      userId: { type: Schema.Types.ObjectId, ref: 'User' },
      role: { type: String },
    },
    attemptCount: { type: Number, default: 0 },
    nextRetryAt: { type: Date },
    gatewayRefundId: { type: String }, // sparse unique when set
  },
  { collection: 'refunds', timestamps: true },
);
// invariant SUM(refunds) ≤ payments.amountMinor (BR-065): service check + pre-update guard
```

## `users`, `sessions`, `auditLogs`, `jobs`, `idempotencyKeys`

```ts
const userSchema = new Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true }, // case-folded → unique index consistent
    passwordHash: { type: String, required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    role: { type: String, enum: ['PASSENGER', 'SUPPORT', 'ADMIN'], required: true },
    status: { type: String, enum: ['ACTIVE', 'SUSPENDED', 'UNVERIFIED'], default: 'UNVERIFIED' },
    phone: { type: String },
  },
  { collection: 'users', timestamps: true },
);

const sessionSchema = new Schema(
  {
    token: { type: String, required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    expiresAt: { type: Date, required: true }, // TTL anchor
    ip: { type: String },
    userAgent: { type: String },
  },
  { collection: 'sessions', timestamps: true },
);

const auditLogSchema = new Schema(
  {
    actorId: { type: Schema.Types.ObjectId, ref: 'User' },
    actorRole: { type: String, required: true },
    action: { type: String, required: true },
    target: {
      type: { type: String, required: true },
      id: { type: Schema.Types.ObjectId, required: true },
    },
    reason: { type: String },
    requestId: { type: String, required: true },
    at: { type: Date, required: true, immutable: true }, // append-only
  },
  { collection: 'auditLogs', timestamps: false },
);

const jobSchema = new Schema(
  {
    type: { type: String, required: true }, // e.g. HOLD_SWEEPER, RECONCILE
    payload: { type: Schema.Types.Mixed },
    runAt: { type: Date, required: true },
    leaseUntil: { type: Date },
    state: { type: String, enum: ['PENDING', 'RUNNING', 'DONE', 'FAILED'], default: 'PENDING' },
    attempts: { type: Number, default: 0 },
    lastError: { type: String },
    finishedAt: { type: Date }, // set on DONE/FAILED — TTL anchor (doc 05 §7)
  },
  { collection: 'jobs', timestamps: true },
);

const idempotencyKeySchema = new Schema(
  {
    key: { type: String, required: true },
    requestHash: { type: String, required: true },
    responseSnapshot: { type: Schema.Types.Mixed },
    expiresAt: { type: Date, required: true }, // TTL anchor, 24 h (BR-035)
  },
  { collection: 'idempotencyKeys', timestamps: true },
);
```
