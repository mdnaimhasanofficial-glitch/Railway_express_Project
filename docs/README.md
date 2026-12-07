# Railway Express — Project Documentation

Railway ticket booking system: search trains, book seats, pay, and manage bookings.

## Stack

| Layer | Technology |
| --- | --- |
| Web UI | Next.js (App Router), TypeScript — `src/app` |
| Styling | Tailwind CSS, shadcn/ui |
| API | Node.js, TypeScript, Express — `src/server` |
| Database | MongoDB (driver or Mongoose, decided per feature doc) |
| Tooling | strict TypeScript, ESLint/Prettier, Vitest (or Jest) |

## Architecture: Modular Monolith

One npm package, two process-backed halves (ADR-0001, amended 2026-12-02): `npm run dev` runs the API and web processes together; in dev, Next.js rewrites proxy `/api/*` (docs/04 §3.2).

- **Web — `src/app`** (plus `components/`, `hooks/`, `lib/`) — Next.js UI. Server components and server actions call the API; UI never holds business rules.
- **API — `src/server`** (plus `src/database/`, `src/modules/`) — Express, the modular monolith, run as its own process. Feature modules expose routes and share only cross-cutting code in `src/server` (app, middleware, errors, logger), `src/database` (pool), and `src/lib` (config). No module imports another module's internals — cross-module needs go through the module's public interface.

```
Railway_Express/
├── AGENTS.md                 # agent working rules (root)
├── README.md                 # quick start
├── .env.example              # one env file for both halves (Next.js reads it natively)
├── package.json              # single package: web + API + tooling
├── tsconfig.json             # strict TS covering src/ and tests/
├── next.config.ts            # Next.js config
├── docs/
│   ├── README.md             # this file: stack, architecture, structure
│   ├── adr/                  # cross-cutting decisions (ADR-0001…)
│   ├── features/             # one doc per feature, written before code
│   ├── design/               # design prompts, one step per session
│   └── api/                  # OpenAPI contract
├── public/                   # Next.js static assets
├── src/
│   ├── app/                  # Next.js App Router: routes, layouts, pages (+ globals.css)
│   ├── components/           # shared UI primitives (shadcn/ui wrappers)
│   ├── hooks/                # shared React hooks
│   ├── lib/                  # shared helpers: config (env), api client, formatters
│   ├── modules/              # feature modules; one folder per feature (server + UI)
│   │   └── <feature>/
│   │       ├── <feature>.routes.ts         # HTTP wiring only
│   │       ├── <feature>.schema.ts         # validation schemas (shared contracts)
│   │       ├── <feature>.service.ts        # business logic
│   │       ├── <feature>.policy.ts         # authorization/eligibility rules
│   │       ├── <feature>.repository.ts     # MongoDB access
│   │       ├── <feature>.types.ts          # module-local types
│   │       ├── index.ts                    # public interface only
│   │       └── ui/                          # feature UI slice (components, hooks)
│   ├── server/               # Express: app.ts (assembly), index.ts (boot), middleware, errors, logger
│   ├── database/             # MongoDB pool + replica-set check (SC-004)
│   └── types/                # cross-cutting shared types (API envelope, error codes)
└── tests/                    # mirrors src/ (node for API, jsdom for UI)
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
