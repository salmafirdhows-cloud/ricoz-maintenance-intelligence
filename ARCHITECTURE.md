# Ricoz target architecture

**Status:** Active implementation uses Next.js App Router + TypeScript, Express + TypeScript and MongoDB + Mongoose in `frontend/` and `backend/src/`. The earlier Vite/FastAPI code remains alongside it as rollback/reference material. Both production builds and lint checks pass; all three API integration tests pass against an ephemeral replica set.

## Required stack

- Next.js App Router and TypeScript for the web UI.
- Node.js + Express.js for the authoritative versioned REST API.
- MongoDB with Mongoose for persistence and ODM.
- Git locally and GitHub for remote collaboration/CI. A GitHub remote has not been confirmed.

No FastAPI, Django, PostgreSQL, SQLAlchemy or alternative database/ODM is part of this target.

## Runtime shape

~~~text
Browser
  └─ Next.js UI (App Router)
       └─ same-origin /api/v1 proxy (optional routing)
            └─ Express API
                 ├─ validation + authentication + RBAC + tenant scope
                 ├─ services (buildings, assets, telemetry, rules, alerts, work orders, admin)
                 ├─ Mongoose models and repositories
                 └─ MongoDB

Approved read-only integrations / simulator
  └─ Express telemetry ingestion
       └─ validation → idempotent persistence → deterministic rules → alerts/audit
~~~

Express owns business rules, tenant authorization, validation and persistence. Next.js may server-render authorized reads and provide interactive controls, but it must not bypass Express policy by querying MongoDB directly.

## Current and intended folder layout

~~~text
frontend/
  app/
    (auth)/login/
    (workspace)/overview/
    (workspace)/buildings/
    (workspace)/assets/
    (workspace)/monitoring/
    (workspace)/alerts/
    (workspace)/work-orders/
    (workspace)/admin/
  components/
  lib/api-client.ts
  lib/auth.ts
  types/
backend/
  src/
    app.ts
    server.ts
    config/
    middleware/
    routes/v1/
    controllers/
    services/
    validators/
    models/
    repositories/
    errors/
    observability/
  tests/
docs/
~~~

The current target entry points are `frontend/app/`, `frontend/components/`, and `backend/src/`. The legacy Vite files remain in `frontend/src/`; the legacy FastAPI app remains in `backend/app/`. Do not remove either until acceptance tests and rollback readiness are confirmed.

## Request and data flow

1. Authenticate the user and resolve an active Membership for the requested organization.
2. Derive allowed organization and building IDs from server-side memberships, never from untrusted body fields.
3. Validate the request with a route DTO/schema and explicit bounds.
4. Call a domain service that checks same-tenant ownership for every referenced entity.
5. Use a scoped Mongoose query/repository, write required audit records, and return an explicit response DTO.
6. Log a correlation ID and safe error code. Do not log credentials, tokens or raw sensitive telemetry.

Telemetry ingestion validates schema, event identity, timestamps, metric/unit and asset scope; stores measured/received times; runs deterministic versioned rules; deduplicates persistent active conditions; and retains evidence on alerts. It is read-only toward physical equipment.

## Authentication and authorization

Preserve the PRD roles and map roles to named permissions. Memberships provide organization scope and optional building scope. Enforce authorization in Express on every endpoint and query. UI navigation is convenience only.

The current MVP uses a short-lived signed bearer token held in Next.js client memory, Argon2id password hashes, and a rate-limited login. Logout is client-side token disposal; server-side token revocation, cookies/CSRF, privileged MFA and service-account lifecycle are open hardening decisions. Approve the production session model before deployment.

Public customer onboarding uses a separate rate-limited request endpoint. It creates a pending `OnboardingRequest` only. Organization creation remains platform-super-admin-only, and request queue/review routes require that role without accepting tenant headers as authority.

Public customer onboarding uses a separate rate-limited request endpoint. It creates a pending `OnboardingRequest` only. Organization creation remains platform-super-admin-only, and request queue/review routes require that role without accepting tenant headers as authority.

## Deployment and operations

Deploy Next.js and Express as Node-compatible services behind TLS. The MongoDB deployment and region are manager decisions; do not assume a cloud provider. Local MongoDB should run as a replica set when transaction behavior is tested. Separate development/test/production credentials and databases. Use health/readiness endpoints, structured logs, metrics, backups, restore tests and managed secrets.

## Safety boundary

Ricoz remains a monitoring, analytics and maintenance-coordination platform. It is not a certified safety system. No endpoint may command elevator movement, doors, brakes, emergency or rescue functions, or write to equipment in the MVP. Safety-related events route qualified personnel to OEM/statutory processes.
