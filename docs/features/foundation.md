# Feature: Foundation (bootstrap, config, database)

Owner tasks: docs/09 T-002, T-003, T-004, T-005. Status: approved via the initialization instruction (2026-12-02).
Deferred parts of T-001 (pipeline, errors, logger, jobs, audit) are specified when T-006/T-007/T-008/T-009/T-010 start — see §7. No silent stubs: nothing below is left unmarked.

## 1. Goal

Bootable project infrastructure for both halves of the modular monolith in one npm package (docs/README, ADR-0001 amended): strict TypeScript, lint/format, test runners, Zod-validated environment, Mongoose connection with replica-set check (SC-004). No business features, no routes, no module logic.

## 2. Structure (docs/README exactly)

```
src/     {app,components,hooks,lib,modules,server,database,types}   # one package, two halves
         server/{app.ts,index.ts}   modules/<feature>/{server files + ui/}
tests/   mirrors src/ at the root (node for API, jsdom for UI)
package.json  tsconfig.json  next.config.ts  .env.example  (root)
```

- `src/modules/<feature>/` folders appear only when a feature doc lands (planned list: docs/README); the UI slice lives in the same folder under `ui/`. Empty roots exist with `.gitkeep`.

## 3. Environment (T-004 — Zod at boot, fail fast)

| Var | Required | Validation |
| --- | --- | --- |
| `NODE_ENV` | no (default `development`) | enum `development \| test \| production` |
| `PORT` | yes | int 1–65535 |
| `MONGODB_URI` | yes | starts with `mongodb://` or `mongodb+srv://` |

- `src/lib/config` reads env **once** per boot (docs/04 §5): load `.env` if present (`process.loadEnvFile`, no dotenv dependency), parse with Zod.
- Invalid/missing vars → process exits 1 with a per-field message. Unit matrix: valid / missing / malformed.

## 4. Database (T-005 — ADR-0003, SC-004)

- Mongoose, one connection per boot; `connectDatabase(uri)` returns the `mongoose` handle for repositories (docs/04 §3.4).
- Boot verifies replica set: `hello` command must return `setName`; otherwise `ReplicaSetUnavailableError` → loud exit (risk R6, docs/09 §8).
- Local single-node RS (documented dev setup):

  ```bash
  docker run -d --name rxp-mongo -p 27017:27017 mongo:8 --replSet rs0
  docker exec rxp-mongo mongosh --quiet --eval "rs.initiate()"
  ```

## 5. Run commands

```bash
# One-time setup — .env is required (boot fails fast without a reachable replica set)
cp .env.example .env && npm install

# Development — both halves of the single package
npm run dev          # concurrently: dev:api (tsx watch src/server → :4000) + dev:web (next dev → :3000)
npm run dev:api      # API only
npm run dev:web      # web only (/api/* proxy wiring lands with T-011, ADR-0001)

# Gates
npm run lint && npm run typecheck && npm test && npm run format:check
npm run build        # web production build (next build)
```

## 6. Test plan (AGENTS 6; mirrors source under `tests/`)

| Layer | Test | Covers |
| --- | --- | --- |
| Unit | `src/lib/config` valid/missing/malformed matrices | T-004 AC |
| Smoke | `src/server/app.ts` assembles; request → 404 envelope-free default (no listeners of our own) | T-002 AC |
| Unit | `connectDatabase` to unreachable URI rejects loudly | T-005 fail path |
| Integration | `connectDatabase` against local RS → connects, `setName` present; auto-**skipped** when no RS (R6) | T-005 AC, SC-004 |
| Component | `/` renders; shadcn `Button` renders | T-003 AC |

Authorization/validation route tests do not apply — no routes exist yet (they attach to T-007+).

## 7. Deferred (owned elsewhere, not built here)

| Item | Task / ADR |
| --- | --- |
| AppError taxonomy + error middleware + envelope | T-006, ADR-0008 |
| Middleware pipeline (requestId → rateLimit → session → authz → Zod) | T-007, ADR-0006 |
| Structured logger | T-008 |
| Job runner / audit collection | T-009 / T-010, ADR-0009 |
| Frontend API client + dev proxy | T-011 |
| CI workflow, module-boundary lint rule | T-013 / T-014 (MQ-046) |

## 8. Dependencies added (AGENTS 7)

One package, two halves. Runtime: `next`/`react` (docs/README), `express` (stack), `mongoose` (ADR-0003 amended), `zod` (ADR-0004 boundary validation), shadcn/ui (stack constraint docs/README). Dev: `typescript`, `tsx` (run the API directly — no build-step ceremony), `vitest` + `@vitejs/plugin-react` + `jsdom` + `@testing-library/react` (docs/08 §2), `supertest` (API test harness, docs/08 §2), `eslint` + `typescript-eslint`, `prettier`, `concurrently` (runs `dev:api` + `dev:web` together — cross-platform process orchestration, AGENTS 7).
