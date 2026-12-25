# Development progress

## Mandatory stack implementation (2026-12-12)

Active implementation now uses Next.js + TypeScript (`frontend/`), Express + TypeScript (`backend/src/`), and MongoDB + Mongoose. The former Vite and FastAPI scaffold remains preserved in `frontend/src/`, `backend/app/`, and backup manifests. No files or data were destructively migrated.

Environment verified: Node.js 24.16.0, npm 11.13.0, Git 2.54.0. Docker, mongod and mongosh are unavailable, and no persistent `MONGODB_URI` or local secrets file is configured. Tests use a single-node ephemeral MongoDB replica set, where transaction support is detected. A team-managed persistent MongoDB connection is still needed for an app demo and persistence check outside isolated tests.

The repository tracks `origin/master`; the existing uncommitted edit to `backend/.env.example` was preserved. See [STACK_MIGRATION_PLAN.md](STACK_MIGRATION_PLAN.md) for preserved work, risks, rollback and next steps.

## Customer onboarding landing page (2026-12-20)

- Added the public root landing page, platform benefits and five-step customer setup explanation. Existing Workspace sign-in and dashboard remain available at `/login`.
- Added a validated, rate-limited public onboarding request API and Mongoose model. Requests remain pending until platform-admin review; the request path does not create a tenant or grant access.
- Added platform-admin-only list/review endpoints and a review queue in the empty-tenant onboarding screen and admin workspace.
- Verified: frontend production build and lint pass; backend TypeScript build and lint pass; Mongo replica-set API integration suite passes (1 file, 4 tests), including valid/invalid public requests, persistence, organization non-creation, and platform-admin-only review.
- Not verified: visual browser walkthrough and production CORS/API integration against persistent deployment configuration.

**Specification:** Predictive HVAC & Elevator Maintenance SaaS PRD v1.0 Working Draft, including Appendix A starter traceability IDs. The source requires manager/domain-expert approval and does not provide final priority weights. The MVP scope and temporary weights below are engineering planning defaults, not stakeholder-approved scope. See [ROADMAP.md](ROADMAP.md).

## Requirement tracker

Statuses: **Not Started**, **In Progress**, **Implemented**, **Tested**. A requirement is counted in verified progress only at **Tested** with passing evidence. Partially implemented/tested items remain In Progress and earn no requirement completion credit.

| ID | Requirement | Priority / weight | Implementation status | Testing status | Evidence | Blockers / remaining work |
|---|---|---:|---|---|---|---|
| AUTH-01 | Secure user sign-in | P0 / 14% | Implemented | In Progress | Argon2id login, rate limiting, signed 30-minute token, `/auth/me`; suite logs in and checks anonymous denial | Browser login, inactive credentials, expiry and production session policy need acceptance |
| TEN-01 | Tenant data is isolated | P0 / 15% | Implemented | In Progress | Passing API test covers cross-tenant denial, building list/detail/update scope and asset create scope | Broader route/role matrix and frontend organization switching remain |
| BLD-01 | Authorized user manages buildings | P0 / 12% | Implemented | In Progress | Passing API test creates/lists sites and rejects out-of-scope detail/update | Full update/archive workflow and browser interaction need acceptance |
| AST-01 | Authorized user registers assets | P0 / 12% | Implemented | In Progress | Passing API test creates/lists assets and rejects out-of-scope site assignment | Update/retire and browser workflow need acceptance |
| TEL-01 | Valid telemetry is ingested | P1 / 14% | Implemented | In Progress | Passing API test persists simulator reading, rejects duplicate event and reads after reconnect | Production source, delayed/out-of-range policy and UI run remain |
| ANM-01 | Rule creates explainable alert | P1 / 10% | Implemented | In Progress | Passing API test evaluates deterministic threshold and persists alert evidence | Cooldown/window/recovery semantics and rule version management remain |
| ALT-01 | Alert lifecycle is auditable | P1 / 9% | Implemented | In Progress | Passing API test acknowledges alert and persists transition | Resolve/dismiss/reopen matrix and browser handling remain |
| WO-01 | Work order can be assigned and closed | P1 / 9% | Implemented | In Progress | Passing API test creates alert-linked order, requires summary and completes it | Assignment/technician UX, verify/reopen and full actor history remain |
| ADM-01 | Admin actions enforce scope | P2 / 3% | In Progress | Not Started | User listing/provisioning API and UI are present | Dedicated API tests, permission matrix, deactivation and audit viewer remain |
| RPT-01 | Reports respect filters and access | P3 / 2% | Not Started | Not Started | None | Export/KPI scope decision needed; intentionally deferred |

## Progress calculation

Weights are temporary engineering priorities from the earlier roadmap and have not been approved by the manager. **Verified progress = sum of weights for requirements whose complete acceptance criteria, including required UI/API integration, are marked Tested with passing evidence.** Partial API tests do not earn requirement completion credit. Current verified progress: **0%**. The API vertical slice passes, but browser interaction and some per-requirement acceptance paths remain untested. Do not claim the 45% milestone until at least 45% of the agreed weighted scope is fully tested and evidenced.

## Current implementation

- Target-stack API/UI and MongoDB models are in place. Frontend and backend production builds and both ESLint runs pass; the full backend integration suite passes against an ephemeral replica set.
- The suite verifies the main API vertical flow: login, organization onboarding, buildings/assets, telemetry idempotency, threshold alert, alert acknowledgement, work-order completion, persistence after reconnect, tenant/building isolation and permission denial.
- A browser workflow against a configured persistent MongoDB service has not been run. Scaffolding and documentation do not count as functional completion.

## Test record

| Date | Check | Result | Evidence |
|---|---|---|---|
| 2026-12-12 | Backend TypeScript production build | Passed | `cd backend; npm run build` exit 0 |
| 2026-12-12 | Backend ESLint | Passed | `cd backend; npm run lint` exit 0 |
| 2026-12-12 | Backend replica-set API integration | Passed | `cd backend; npm test`: 1 file, 3 tests passed; persistence, transactions and scope checks included |
| 2026-12-12 | Next.js production build | Passed | `cd frontend; npm run build`; static route `/` generated |
| 2026-12-12 | Frontend ESLint | Passed | `cd frontend; npm run lint` exit 0 |
| 2026-12-12 | Backend npm audit | Passed | `cd backend; npm audit`: 0 vulnerabilities after updating Vitest and mongodb-memory-server |
| 2026-12-12 | Persistent MongoDB app startup / browser workflow | Blocked | No local MongoDB/Docker or configured connection URI; `.env` intentionally not created |
| 2026-12-12 | Git status/log/remote | Inspected | `master`, zero commits, no remote; project files untracked |
| 2026-12-20 | Onboarding backend integration | Passed | `cd backend; npm test`: 1 file, 4 tests passed; request validation, DB persistence, no tenant provisioning, platform-admin review and RBAC denial |
| 2026-12-20 | Next.js production build and ESLint | Passed | `cd frontend; npm run build` generates `/` and `/login`; `npm run lint` exit 0 |
| 2026-12-20 | Express TypeScript build and ESLint | Passed | `cd backend; npm run build` and `npm run lint` exit 0 |
| 2026-12-20 | Browser walkthrough / deployment integration | Not Run | No UI browser walkthrough or deployed Vercel-to-Render/API configuration check was completed |

## Remaining / blocked decisions

- Confirm working-draft MVP scope, priority weights, initial roles and acceptance criteria; current weights are engineering defaults only.
- Configure an approved persistent MongoDB replica set and provide its URI through local environment configuration (do not send secrets in chat).
- Confirm pilot sites, HVAC/elevator types, approved read-only data sources and telemetry profile.
- Confirm retention/security/hosting obligations and whether export/reporting is in MVP.
- Review Mongo indexes and transaction-backed workflows against the approved managed replica set before any pilot deployment.
