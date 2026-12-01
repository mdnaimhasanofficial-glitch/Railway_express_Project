# Railway Express — Project Documentation

Railway ticket booking system: search trains, book seats, pay, and manage bookings.

## Stack

| Layer | Technology |
| --- | --- |
| Frontend | Next.js (App Router), TypeScript |
| Styling | Tailwind CSS, shadcn/ui |
| Backend | Node.js, TypeScript, Express |
| Database | MongoDB (driver or Mongoose, decided per feature doc) |
| Tooling | strict TypeScript, ESLint/Prettier, Vitest (or Jest) |

## Architecture: Modular Monolith

Two apps in one repository:

- **`Frontend/`** — Next.js UI. Server components and server actions call the backend; UI never holds business rules.
- **`Backend/`** — a single deployable API organized as isolated feature modules. Modules expose routes and share only `src/shared/` infrastructure (config, db connection, errors, middleware). No module imports another module's internals — cross-module needs go through the module's public interface.

```
Railway_Express/
├── AGENTS.md                 # agent working rules (root)
├── docs/
│   ├── README.md             # this file: stack, architecture, structure
│   ├── architecture/         # cross-cutting decisions (auth, db, errors)
│   └── features/             # one doc per feature, written before code
├── Frontend/                 # Next.js + TS + Tailwind + shadcn/ui
│   ├── src/
│   │   ├── app/              # routes, layouts, pages
│   │   ├── components/       # shared UI primitives (shadcn/ui wrappers)
│   │   ├── features/         # UI feature slices (booking-search, my-bookings, …)
│   │   ├── lib/              # api client, config, small helpers
│   │   └── styles/
│   ├── tests/                # mirrors src/
│   ├── package.json
│   └── tsconfig.json
└── Backend/                  # API — the modular monolith
    ├── src/
    │   ├── modules/          # feature modules; one folder per feature
    │   │   └── <feature>/
    │   │       ├── <feature>.routes.ts        # HTTP wiring only
    │   │       ├── <feature>.schema.ts       # validation schemas
    │   │       ├── <feature>.service.ts      # business logic
    │   │       ├── <feature>.repository.ts   # MongoDB access
    │   │       └── <feature>.types.ts        # module-local types
    │   ├── shared/           # config, db, middleware, errors, result helpers
    │   ├── app.ts            # express app assembly
    │   └── server.ts         # bootstrap/listen
    ├── tests/                # mirrors src/
    ├── package.json
    └── tsconfig.json
```

Planned feature modules (extend only as approved): `auth`, `users`, `trains`, `search`, `seats`, `bookings`, `payments`.

## Conventions

- **Strict TypeScript** everywhere; no `any`, no unchecked casts.
- **Validation and authorization on the server** at every route boundary; the UI is not a security layer.
- **Tests for every feature** under `tests/`, mirroring source paths: happy path, validation failure, authorization failure.
- **Documentation-first**: a feature lands as `docs/features/<feature>.md` before any code.

## Working with docs

- Read only the section you need; do not re-read whole files.
- Do not paste or summarize documents back — cite the relevant part only.
