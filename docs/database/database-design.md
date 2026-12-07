# Database Design — Mongoose layer

Sources: [`docs/05-database-design.md`](../05-database-design.md) (logical design, field contract, embedded-vs-referenced), [`docs/adr/ADR-0003-mongodb-access.md`](../adr/ADR-0003-mongodb-access.md) (Mongoose, amended), [`docs/adr/ADR-0004-validation-zod-boundary.md`](../adr/ADR-0004-validation-zod-boundary.md), [`docs/features/foundation.md`](../features/foundation.md) §4 (SC-004).

The logical design — fields, rationale, embedded-vs-referenced decisions — lives in doc 05; it is unchanged. This file maps that contract onto Mongoose in `api/`. Companion files: [collection-schema.md](./collection-schema.md), [index-strategy.md](./index-strategy.md), [transaction-strategy.md](./transaction-strategy.md). No business logic in this document.

## 1. Connection & boot

- **One Mongoose connection per boot** — `src/shared/db/database.ts` → `connectDatabase()` reads `MONGODB_URI`, connects, verifies the deployment reports a replica set (`hello.setName`), and exits loudly otherwise (foundation §4, SC-004).
- Local dev replica set: docker commands in foundation §4.
- Mongoose is a process-wide singleton: models compile once per process; `tsx watch` restarts the process on file change, so no `mongoose.models` re-registration guards are needed.

## 2. Where models live (module ownership)

- Each module owns its schemas/models: `src/modules/<feature>/<feature>.model.ts` (e.g. `train.model.ts`).
- Queries live in `<feature>.repository.ts`; services call repositories and pass the transaction `session` when an operation spans documents ([transaction-strategy.md](./transaction-strategy.md)).
- **Module boundary:** a module imports only its own model. Cross-module links are `ObjectId` + `ref: '<ModelName>'` strings; `populate()` runs only at composition edges, through the owning module's public interface — never inside availability/booking hot paths.

## 3. Schema conventions

| Concern | Convention | Why |
| --- | --- | --- |
| Collection name | Always set explicitly: `{ collection: 'seatLegs' }` | Mongoose pluralizes/lowercases model names (`SeatLeg` → `seatlegs`), which would silently break the doc 05 §3 name contract |
| Timestamps | `timestamps: true` on every schema | Maintains `createdAt`/`updatedAt` (doc 05 §3) |
| Types | `new Schema<DocType>(...)` with module-local types from `<feature>.types.ts` | Strict TS (AGENTS 3); no `any` |
| ObjectIds | `Schema.Types.ObjectId` + `ref` for references | Links per doc 05 §1 table |
| Immutable snapshots | `immutable: true` on journey `stops`/`coachLayout`/`fares`, audit `at` | Published journeys are immutable views (BR-005/014) |
| Enums | `enum: [...]` on every status/type field | DB-level constraint per doc 05 §4 |
| Money | `amountMinor: { type: Number, min: 0 }` — integer minor units only | Zod asserts integer at the HTTP boundary (ADR-0004); no floats, no currency math in Mongo |
| Strings | `trim`, `maxlength`, `uppercase`/`lowercase` where the key is case-folded (`stations.code`, `users.email`) | Case-folded unique indexes are only consistent if casting normalizes before the index |
| Soft delete | `active`/status flags — no Mongoose delete hooks or middleware | Predictable writes; deletion is a domain decision |
| Validation boundary | Mongoose enforces **constraints only** (required, enum, range, match). Business rules (overlap legality, policy windows, state transitions) stay in services | Single validation layer — ADR-0003, doc 05 §4 |

## 4. Embedded vs referenced

No change from doc 05 §1 (decision table). Mongoose expression:

- Embedded arrays → subdocument schemas with `{ _id: false }` (`routeStops`, `coachLayout`, `passengers`, `callbacks`).
- References → `ObjectId` + `ref`; resolved by `populate()` only where a composition edge needs it.

## 5. Read/write style

- Reads: `.lean()` for lists and projections; hydrate a document only when it will be `.save()`d.
- Hot paths (availability, booking) use explicit `.select()` projections — never load a whole journey/booking to answer a narrow question.
- Bulk: `insertMany` for `seatLegs` rows inside the allocation transaction.
- No `populate()` inside transactions — extra round trips widen the transaction window (contention ↑).

## 6. Out of scope here

| Topic | File |
| --- | --- |
| Per-collection field schemas | [collection-schema.md](./collection-schema.md), contract: doc 05 §3 |
| Index declarations, TTL, sync | [index-strategy.md](./index-strategy.md) |
| Sessions, allocation flows, fallback | [transaction-strategy.md](./transaction-strategy.md) |
