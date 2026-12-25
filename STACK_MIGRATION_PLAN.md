# Stack migration plan

## Executive finding

The mandatory target is implemented in parallel with the preserved legacy files: Next.js/TypeScript (`frontend/app`), Express/TypeScript (`backend/src`) and Mongoose models for MongoDB. The earlier Vite, FastAPI, SQLAlchemy and Alembic files remain untouched for rollback/reference. Both production builds and lint checks pass. All three API integration tests pass against an ephemeral MongoDB replica set, including tenant/building access control and persistence after reconnect.

The repository tracks `origin/master`; a pre-existing uncommitted edit to `backend/.env.example` was present during this feature and was preserved. The original PRD PDF was preserved; technical changes are recorded in `PRD_v1.0_Stack_Amendment.md`.

Node 24.16.0, npm 11.13.0 and Git 2.54.0 are available. MongoDB server/shell and Docker are absent, and no `MONGODB_URI` or local `.env` is configured. The integration suite uses a pinned `mongodb-memory-server` replica set; API behavior is verified there, while persistent environment and browser checks remain blocked. No destructive data conversion has occurred.

## Compatibility inventory from the previous development turn

|---|---|---|
| Area | Preserved/target implementation | Compatibility |
|---|---|---|
| UI | Target Next App Router in `frontend/app`, existing Vite code in `frontend/src` | Target UI calls Express and reads live API records; Vite source and manifest backup remain for rollback. UI token is memory-only. |
| API | Target Express TS in `backend/src`; FastAPI in `backend/app` | New `/api/v1` routes implement core workflow. Route parity is incomplete and acceptance must pass before removing legacy. |
| Persistence | Target Mongoose schemas/indexes; SQLAlchemy/Alembic preserved | Target data models validate/index Mongo documents. No SQLite/PostgreSQL-to-Mongo data migration is done or needed for fresh target data yet. |
| Auth/RBAC | Target Argon2id/JWT, Membership scopes in Express; old Python auth preserved | Role names/scoping intent reused; scoped read test exposed and fixed a building list filter. Full test pass remains outstanding. |
| Features | Target organizations, buildings/assets, telemetry/rules, alerts, work orders, dashboard, admin | Functional routes/UI exist; API integration tests exercise vertical slice. Requirement completion remains uncredited until acceptance evidence passes. |
| Tests | Target Vitest/Supertest + `mongodb-memory-server`; legacy pytest preserved | Three API integration tests pass. The test server binary is pinned to MongoDB 7.0.14 because the default newer Windows binary requires a missing VC++ runtime on this host. |
| Config/deploy | Node manifests, env examples, Mongo compose and old Python/Vite config | No secrets created. Local Docker/Mongo absent. Backend dependency audit reported six advisories at install and requires follow-up. |
| Version control | Git initialized, target and legacy files uncommitted | No commits or remote. Do not stage or push before user/team decides baseline policy and GitHub repo. |

## Reusable work

- PRD requirements, IDs, safety limits, user journeys and roadmap.
- UI visual language, responsive styles and interactions after compatibility/accessibility review.
- API paths, DTO intent, validations and workflow semantics.
- Entity field inventory and tenant-scoping requirements as mapping references.
- Simulator scenarios and integration-test acceptance cases after porting.
- Progress weights/roadmap as provisional planning only.

Do not treat the unverified code as production-ready. Do not use relational ORM behavior as a MongoDB integrity guarantee.

## Non-destructive migration sequence

1. **Protect current work.** Create an agreed baseline branch/commit after confirming the intended Git identity and remote. Do not reset, delete, rename over, force-push or overwrite current code.
3. **Freeze API/business parity.** Export current OpenAPI if the old app runs; otherwise use API.md and PRD acceptance. Record payloads, status/errors, permissions, tenancy and side effects. Ask manager only about product decisions still open in the PRD.
4. **Finish target validation.** Pass the full existing replica-set API integration suite, frontend/backend builds/lint, and add remaining critical acceptance tests. Verify with configured persistent MongoDB before team demo.
5. **Harden MongoDB/Mongoose layer.** Confirm index creation and tenant reference invariants, monitor duplicate-active-alert races and restrict DB user roles. Do not assume a cloud provider/region.
6. **Complete auth/RBAC acceptance.** Test anonymous denial, tenant/building mismatch, role escalation, inactive users, expiry/logout and service-account separation. Decide cookie vs bearer behavior before production.
7. **Port features incrementally.** Buildings → assets → simulator/ingestion/rules → alerts → work orders/assignment → dashboard/admin. Preserve /api/v1 semantics where practical. Add parity/security tests at each slice.
8. **Plan data conversion after inventory.** Determine whether SQLite files exist and contain user data; PostgreSQL was only configured earlier, and Docker was unavailable then. Build a dry-run, idempotent import with mapping, duplicate detection, tenant/reference reconciliation, checkpoint/resume, backup and rollback. Never change source data in place.
9. **Finish Next.js client.** Improve loading/error states and role-aware user administration; keep UI data API-backed, not fixture-backed.
10. **Cut over with approval.** Verify critical PRD workflows, access controls, backup/restore and rollback. Keep legacy read-only through the approved rollback window. Remove legacy code only in a separate reviewed change.

## Risks and blockers

- **MongoDB runtime:** no persistent local MongoDB/Docker service or URI is configured. In-memory replica-set tests can validate behavior but do not replace testing against the team's deployment.
- **No GitHub remote/access:** the user mandated GitHub, but repo/account selection and authorized credentials are unknown. No push or publication has occurred.
- **Unverified legacy baseline:** preserved Python/Vite code and its tests have not been exercised in this session and are not part of the target startup path.
- **Data presence now unknown:** do not assume the workspace still has no databases or user data. Inventory and backup before planning conversion.
- **MongoDB constraints differ:** references are not foreign keys; services must enforce tenant integrity. Plan unique index build, duplicate cleanup, transaction topology and denormalization.
- **Replica-set requirement:** transactions fail on a standalone MongoDB topology; the code detects topology and rejects multi-document transaction writes safely. The test topology verifies replica-set support, while managed Mongo compatibility remains to be checked.
- **Session compatibility:** bearer-to-cookie changes alter CSRF and browser behavior; choose and test intentionally.
- **Open product choices:** pilot, equipment/OEMs, metrics, notifications, role scope, retention, hosting region/security and acceptance approval remain open in the PRD.
- **Non-destructive boundary:** no legacy code/data was deleted or converted. No commit, push or remote change was made.

## Recommended next steps

1. Pass the full API integration rerun and frontend lint; fix any remaining defects.
2. Configure an approved persistent Mongo replica set and verify health, bootstrap, indexes and API persistence.
3. Add tests for admin provisioning, role matrix, alert transition history and frontend/API login workflow.
4. Review session model, retention, metrics, pilot hardware and report scope with the manager; these remain decisions, not assumed approvals.
5. Establish a reviewed Git commit and GitHub remote when the project owner provides the repository/identity policy.
6. Keep legacy scaffold until the target is verified and the rollback window is agreed.
