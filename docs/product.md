# Railway Express — Product Overview

One-page hub: what the product is, its features, and how a user moves through it. Detail lives in the linked docs — this file never duplicates them.

- **Product:** Railway ticket booking — search trains, book seats, pay, manage bookings.
- **Audience:** Guest, Passenger, Support, Admin (roles and permission catalog: `02-user-roles-and-flows.md` §1–§3).

## 1. Repo layout

Two deployable apps, one repository (ADR-0001):

| Half | Path | Responsibility |
| --- | --- | --- |
| Web | `Frontend/` | Next.js (App Router), UI only — no DB access, no business rules |
| API | `Backend/` | Express modular monolith — validation, authorization, business logic, MongoDB |

Each app owns its own `package.json`, `tsconfig.json`, `src/`, `tests/`. API feature modules live under `Backend/src/modules/<feature>/`; their UI slices live under `Frontend/src/`.

> **Open item:** `docs/README.md` and ADR-0001 still describe a single-package layout (`src/app`, `src/server`, one `package.json`) with module UI slices inside `Backend`. Until they are amended, treat §1 as the target and the two older docs as stale. See §8.

## 2. Feature list

One row per planned module (owners and sources: `09-development-roadmap.md` §4).

| Module | Feature | Workflow | Phase |
| --- | --- | --- | --- |
| `auth` | Register, login, sessions, `/auth/me`, CSRF, rate limits | WF-001, WF-002 | 1 |
| `users` | User records, roles, account status | WF-010 | 1 |
| `trains` | Trains and coach layouts | WF-008 | 2 |
| `routes` | Stations, routes, versions | WF-008 | 2 |
| `schedules` | Journeys: publish, snapshots, fares, trip status | WF-008 | 2 |
| `search` | Origin→destination search over published journeys | WF-003 | 2 |
| `seats` | Inventory, availability reads, atomic seat allocation | WF-003, WF-004 | 2–3 |
| `bookings` | Booking creation, PNR, state machine, holds, history | WF-004, WF-006 | 3 |
| `payments` | Gateway session, IPN, verification, refunds | WF-005, WF-007 | 4–5 |
| `admin / support ops` | Oversight, user/role admin, audit, dashboard | WF-008, WF-009, WF-010 | 6 |

## 3. User workflows

Full step-by-step flows: `02-user-roles-and-flows.md` §5.

| ID | Workflow | Primary role |
| --- | --- | --- |
| WF-001 | Registration | Guest |
| WF-002 | Login | Guest |
| WF-003 | Train search | Guest (PM-010) |
| WF-004 | Booking (seats → passengers → payment) | Passenger (PM-011) |
| WF-005 | Payment — SSLCommerz | Passenger (PM-030) |
| WF-006 | Cancellation | Passenger (PM-013/015) |
| WF-007 | Refund | Support + Admin (PM-016/017/033) |
| WF-008 | Train & schedule administration | Admin |
| WF-009 | Booking oversight & support assistance | Support + Admin |
| WF-010 | User & role administration | Admin |

**Booking states:** `02-user-roles-and-flows.md` §4. **Status vocabulary shown in UI:** `06-ux-specification.md` §4.1.

## 4. Screens

Sitemap with audience and workflow mapping: `06-ux-specification.md` §2.

- **Public:** `/`, `/search`, `/login`, `/register`, `/password-reset`
- **Passenger:** `/account`, `/account/profile`, `/bookings`, `/bookings/[id]`, `/bookings/[id]/ticket`
- **Booking wizard:** `/bookings/new/seats` → `/bookings/new/passengers` → `/bookings/new/payment`
- **Gateway return:** `/payments/return`
- **Staff:** `/admin`, `/admin/trains`, `/admin/schedules`, `/admin/bookings`, `/admin/refunds`, `/admin/users`, `/admin/audit`

Guest search is allowed; every write route re-checks authorization on the server.

## 5. Delivery phases

Milestones and exit criteria: `09-development-roadmap.md` §3.

| Phase | Name | Milestone |
| --- | --- | --- |
| 0 | Foundation | M0 — pipeline + error contract proven end-to-end |
| 1 | Identity | M1 — authenticated user reaches a permission-gated route |
| 2 | Catalog & search | M2 — guest searches and sees honest availability |
| 3 | Booking core | M3 — no double-sell; holds expire correctly |
| 4 | Payments | M4 — paid booking reaches `CONFIRMED`, ticket shown |
| 5 | Cancellation & refunds | M5 — cancel → refund lifecycle green |
| 6 | Operations | M6 — all roles complete their journeys (doc 02 §6) |
| 7 | Hardening & release | M7 — MVP release candidate |

## 6. Out of scope (for now)

Connecting routes (MQ-015), waitlist (MQ-031), rebooking/date change (MQ-030), ticket PDF download, notification center (MQ-001/007). Source: `06-ux-specification.md` §2 and `09-development-roadmap.md` §10.

## 7. Doc index

| Doc | Contains |
| --- | --- |
| `README.md` | Stack, architecture, folder structure, conventions |
| `02-user-roles-and-flows.md` | Roles, permissions, booking states, WF-001…010 |
| `03-domain-rules.md` | Entities, overlap rule, seat allocation, booking/payment rules |
| `04-system-architecture.md` | Architecture, boundaries, request lifecycle |
| `05-database-design.md` | Collections, concurrency protocol, expiry, retention |
| `06-ux-specification.md` | Sitemap, shell, UI patterns, states |
| `07-security-threat-model.md` | Threats and controls |
| `08-testing-strategy.md` | Test layers and policy |
| `09-development-roadmap.md` | Phases, module map, tasks, risks |
| `features/` | One doc per feature, written before its code |
| `adr/` | Cross-cutting decisions ADR-0001…0009 |
| `api/openapi.yaml` | API contract |

## 8. Open items

| # | Item | Blocks |
| --- | --- | --- |
| 1 | Amend `docs/README.md` structure + ADR-0001 from one npm package to `Frontend/` + `Backend/` | Doc/code consistency |
| 2 | Decide where feature UI slices live (`Frontend/src/<feature>/` vs `Frontend/src/modules/<feature>/ui/`) and how shared API types cross the app boundary | First UI feature |
| 3 | Root `npm run dev` running both apps, and the dev proxy for `/api/*` | Phase 0 exit (M0) |
