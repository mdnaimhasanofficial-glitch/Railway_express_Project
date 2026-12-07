# AGENTS.md — Railway Ticket Booking

Repo layout, architecture, and folder structure are defined in [`docs/README.md`](docs/README.md). Read it once before working here; do not re-read it on every task.

## Rules (mandatory)

### 1. Documentation-first
- Every feature starts as a doc in `docs/features/<feature>.md` (goal, data model, endpoints, validation, auth, test plan).
- Code work happens only after the doc exists and is approved for the current task.
- Update the matching doc in the same change when behavior shifts.

### 2. Folder structure
- Follow the structure in `docs/README.md` exactly. Files go where that structure says, not where convenience suggests.
- Do not create new top-level directories, apps, or packages without approval.

### 3. Strict TypeScript, consistent naming
- `strict: true`; no `any`, no unverified `as`, no implicit `any` params. `unknown` + narrowing over `any`.
- Explicit types on exported functions, route handlers, and schemas.
- Naming: `camelCase` for variables/functions/files, `PascalCase` for types/classes/React components/constants groups, `UPPER_SNAKE_CASE` for env vars and true constants, `kebab-case` for directories and route paths.
- One concept, one name — reuse existing terms from `docs/` instead of inventing synonyms.

### 4. Business logic in feature modules
- Domain logic lives inside the owning feature module (`src/modules/<feature>/`); its UI slice lives in the same folder under `ui/`.
- Routes/controllers stay thin: parse → authorize → call module → respond.
- No logic in controllers, components, or shared code that belongs to a module.

### 5. Server-side validation and authorization
- Validate every request on the server (request body, params, session) at the boundary before touching business logic.
- Authorization is checked server-side on every route; the UI is never the only gate.
- Never trust data from the client, including session claims.

### 6. Tests for every feature
- Every feature ships with tests covering happy path, validation failure, and authorization failure.
- No feature is complete without its tests passing; report test results with the change.
- Tests live under `tests/` mirroring the source path.

### 7. No unnecessary dependencies or abstractions
- Add a dependency only if the task cannot be done reasonably with what is already installed; justify it in the response.
- No speculative wrappers, base classes, factories, or "utils for later". One level of indirection max unless a doc requires more.
- Prefer straightforward code over clever code.

### 8. No unrelated file modifications
- Change only files required by the current task. No drive-by reformatting, renames, or config tweaks.
- Do not touch files you did not create unless the task requires it; if you must, say why.

### 9. Read only task-relevant files
- Open only the files needed for the current task. Do not read whole directories, lockfiles, or large generated files.
- Use search to locate code instead of reading files speculatively.

### 10. Never repeat or summarize entire documents
- Quote only the lines needed to answer the question. Never paste or paraphrase a whole file, doc, or spec.

### 11. Keep responses short
- Report: changed files, what they do, tests run and their result. Nothing else.
- No restating the task, no recapping already-known context, no filler.

### 12. Never implement unapproved features
- Implement only what the current task or an approved `docs/features/` entry specifies.
- No shortcuts, extras, "while I'm here" improvements, or future work.
- If a task is ambiguous or requires an unapproved feature, stop and ask.
