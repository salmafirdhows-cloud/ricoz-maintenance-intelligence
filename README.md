# Ricoz Predictive HVAC & Elevator Maintenance

> **Stack status (2026-12-12):** The mandated Next.js + TypeScript, Express + TypeScript, MongoDB + Mongoose implementation now exists alongside the preserved Vite/FastAPI scaffold. Frontend/backend builds, lint, the full API integration suite, and npm audit pass. Tests use an ephemeral MongoDB replica set. The preserved scaffold has not been deleted or migrated in place. A persistent MongoDB URI is still needed to demo outside the test harness.

An MVP monitoring and maintenance coordination workspace based on the **Predictive HVAC & Elevator Maintenance SaaS PRD v1.0 Working Draft**. It handles organization-scoped buildings, HVAC/elevator assets, simulated telemetry, deterministic threshold rules, alerts, and work orders. Equipment integrations are read-only; no equipment command or elevator safety-control path exists.

## Active target architecture

- **Frontend:** Next.js App Router + TypeScript (`frontend/app`, `frontend/components`).
- **Backend:** Express 5 + TypeScript (`backend/src`) with `/api/v1` routes, Zod validation, JWT authentication, Argon2id password hashes, RBAC and tenant-aware Mongoose queries.
- **Database:** MongoDB through Mongoose. Schemas/indexes and transaction-topology detection are implemented. Configure a replica set or sharded Mongo service for transaction-backed writes.
- **Monitoring:** simulated readings are persisted, deduplicated by tenant event ID, and evaluated synchronously against deterministic threshold rules. No physical equipment write path exists.
- **Preserved rollback scaffold:** earlier Vite files and Python/FastAPI files remain in place; they are not the active implementation and are not overwritten by the new runtime.

## Previous scaffold architecture (preserved, not active)

- **Frontend:** React + TypeScript + Vite single-page application (`frontend/`).
- **Backend:** FastAPI modular monolith (`backend/app/`) with versioned `/api/v1` routes and OpenAPI docs in development.
- **Database:** SQLAlchemy 2 relational models. SQLite is the zero-install local default; PostgreSQL 16 is provided in `compose.yaml` for a pilot/deployment profile.
- **Authentication:** short-lived signed bearer tokens; Argon2 password hashes. Tokens are held in browser memory by this MVP UI.
- **Authorization:** organization membership roles plus optional building scope, checked on backend requests. API denies by default.
- **Monitoring:** authenticated REST ingestion endpoint and explicit manual simulator UI; deterministic rules run synchronously when readings arrive.

## Run the target stack

Requirements: Node.js 24+, npm, Git, and MongoDB configured as a replica set (local Docker Compose or approved managed URI).

1. Configure `backend/.env` from `backend/.env.example`. Set a unique random `AUTH_SECRET` (at least 32 characters) and bootstrap account password. Keep secrets out of Git.
2. If Docker is available, start the local-only Mongo replica set with `docker compose -f compose.mongo.yaml up -d`. Otherwise configure `MONGODB_URI` for an approved replica set or sharded cluster.
3. In `backend/`: run `npm ci`, `npm run db:indexes`, `npm run bootstrap`, then `npm run dev`.
4. In a second terminal, in `frontend/`: run `npm ci`, copy `.env.example` to `.env.local` if the API URL differs from the default, then `npm run dev`.
5. Open `http://127.0.0.1:3000`. The API listens on `http://127.0.0.1:4000`; readiness is `/api/v1/health/ready`.

Detailed setup and test commands: [docs/OPERATIONS.md](docs/OPERATIONS.md). Endpoint and database details: [API.md](API.md) and [DATABASE.md](DATABASE.md). Progress and verified evidence: [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md).

## Preserved legacy scaffold setup (not active)

The commands in this section run the existing, non-compliant scaffold. They are retained for reproducibility and inspection only. The manager-mandated target application does not exist yet.

Requirements: Python 3.11+, Node.js 20+, npm. Docker is optional and only needed for the PostgreSQL profile.

1. Copy `.env.example` to `.env`. Set `APP_SECRET_KEY` to a random value of 32 or more characters and set a unique `BOOTSTRAP_ADMIN_PASSWORD` of at least 12 characters. Keep `.env` out of Git.
2. From the project root:

   ```powershell
   python -m venv .venv
   .venv\Scripts\Activate.ps1
   python -m pip install -r backend\requirements.txt
   ```

3. Bootstrap the first organization administrator (safe to run once; it does not reset existing credentials):

   ```powershell
   cd backend
   alembic upgrade head
   python -m app.seed
   uvicorn app.main:app --reload
   ```

   API health: `http://127.0.0.1:8000/health`; interactive API reference: `http://127.0.0.1:8000/docs`.

4. In a second terminal:

   ```powershell
   cd frontend
   npm install
   npm run dev
   ```

   Open the Vite URL printed in the terminal. The default frontend API URL is `http://localhost:8000/api/v1`; override it with `VITE_API_URL` in a frontend `.env.local` file.

Apply the schema before bootstrapping with `alembic upgrade head` from `backend/`. For PostgreSQL, set `POSTGRES_PASSWORD` and a `DATABASE_URL` using the `postgresql+psycopg` scheme in `.env`, start `docker compose up -d db`, and run the same migration and bootstrap steps. **Production deployment must use reviewed migrations and managed secrets; do not expose the development bootstrap configuration.**

## MVP workflow

1. Sign in with the bootstrapped organization admin.
2. Create a building, then register an HVAC or elevator asset.
3. Open **Monitoring**, configure a metric threshold rule, then submit a simulated reading that crosses it.
4. Review and acknowledge the resulting alert, create a work order, and record a completion summary.
5. Add users from **Admin** with a role and building scope.

Simulator submissions are test inputs stored as telemetry records; they are **not** a live sensor or OEM integration. Dashboard values are queried from database records. “Not assessed” is shown instead of implying an asset is healthy when no evidence exists.

## Roles in the MVP

| Role | Initial access |
|---|---|
| Organization Admin | Organization buildings/assets/rules/users; alerts and work orders |
| Building Admin | Assigned building user administration and operational write access |
| Facility Manager | Scoped assets, telemetry/rules access as granted, alerts and work orders |
| Technician | Assigned work orders and completion updates |
| Read-only Owner | Scoped read views |
| Platform Super Admin / Integration Service Account | Reserved for later hardening; no self-service/global control path in this MVP |

Role scope is enforced on the API. The initial UI exposes core pages; sensitive writes still require backend authorization.

## API outline

All routes use `/api/v1`. Main routes:

| Method | Route | Purpose |
|---|---|---|
| POST | `/auth/login` | Sign in and receive a short-lived bearer token |
| GET | `/auth/me`, `/organizations` | Current user and memberships |
| POST | `/onboarding-requests` | Public, rate-limited customer onboarding request (queues for review; does not create an organization) |
| GET/PATCH | `/admin/onboarding-requests` | Platform-super-admin request queue and approve/decline status |
| GET/POST/PATCH | `/buildings` | Scoped building registry |
| POST | `/buildings/{id}/archive` | Archive a site while preserving history |
| GET/POST/PATCH | `/assets` | Scoped HVAC/elevator asset registry |
| POST | `/assets/{id}/retire` | Retire equipment without deleting its history |
| POST | `/rules` | Create a deterministic metric threshold rule |
| POST | `/telemetry/ingest` | Validate, persist, deduplicate, and evaluate a reading |
| GET | `/assets/{id}/telemetry` | Read bounded recent telemetry for an asset |
| GET/PATCH | `/alerts` | List alerts and record lifecycle transitions |
| GET/POST/PATCH | `/work-orders` | Create and update maintenance tasks |
| GET | `/work-orders/assignees` | List in-scope active technicians |
| POST | `/work-orders/{id}/assign` | Assign a task to a scoped technician |
| GET | `/dashboard` | Database-backed operational counts |
| GET/POST | `/admin/users` | Scoped organization user provisioning |

Requests accept `X-Organization-Id` to select an organization the authenticated user belongs to. Express returns safe error envelopes; request validation uses Zod. Telemetry uses UTC ISO-8601 timestamps and tenant-scoped event IDs for duplicate rejection.

## Development and tests (preserved scaffold)

The work-order API supports scoped technician assignment with `GET /api/v1/work-orders/assignees` and `POST /api/v1/work-orders/{id}/assign`. Asset details can be updated with `PATCH /api/v1/assets/{id}` and retired with `POST /api/v1/assets/{id}/retire`; retirement preserves the record for history.

From `backend/`, run `pytest`. From `frontend/`, run `npm run build`. Tests cover login, unauthenticated denial, tenant isolation, the telemetry-rule-alert-work-order flow, duplicate readings, completion summaries, and admin validation. See [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md) for requirement-level evidence and remaining work.

## Known limitations and next work

- MongoDB operations require a replica set or sharded cluster for transaction-backed onboarding and work flows. Persistent service configuration and browser acceptance remain part of deployment setup.
- No email invitations, SMS/push, real BMS/OEM protocol connector, outage record model, attachment upload, maintenance plans, CSV/PDF reporting, MFA, refresh-token revocation, or predictive ML is implemented.
- Alert cooldown, duration/sample windows, rule simulation/version management, integration credentials, and notification delivery are not yet implemented.
- Telemetry data quality/retention policies and access review tooling require product-owner decisions.
- Extend the current login and public-request rate limits with deployment monitoring, stronger session management, production CORS/TLS checks, backups, and security review before a pilot.

## Stack and PRD traceability

The original PDF remains unchanged; [PRD_v1.0_Stack_Amendment.md](PRD_v1.0_Stack_Amendment.md) records the technical stack amendment while preserving functional requirements and IDs. See [ARCHITECTURE.md](ARCHITECTURE.md), [DATABASE.md](DATABASE.md), [API.md](API.md), and [STACK_MIGRATION_PLAN.md](STACK_MIGRATION_PLAN.md). The existing GitHub-tracking branch and local configuration are preserved.

## Decisions recorded

See [ROADMAP.md](ROADMAP.md) for the v1.0 interpretation, sequence, acceptance criteria, assumptions, open decisions, and risks. The source is a working draft and remains subject to manager/domain-expert approval.
