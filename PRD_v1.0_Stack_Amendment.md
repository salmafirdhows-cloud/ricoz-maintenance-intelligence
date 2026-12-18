# PRD v1.0 Technical Stack Amendment

**Status:** Engineering amendment prepared 12 December 2026. The original PDF remains unchanged. This amendment changes technical specifications only; it does not approve new business scope or alter Appendix A requirement IDs.

**Source:** Predictive HVAC & Elevator Maintenance SaaS PRD v1.0 Working Draft, prepared 7 December 2026. The source labels itself for manager and domain-expert review. The manager-mandated stack supplied for this project governs technology selection. This amendment is not evidence of product-owner approval or completed code migration.

## Change control and precedence

The required target is Next.js for the frontend, Node.js with Express.js for the backend, MongoDB for the database, Mongoose as ODM, and Git with GitHub for version control. FastAPI, Django, PostgreSQL, SQLAlchemy and alternatives are not permitted unless the manager explicitly approves an exception.

This amendment supersedes conflicting proposed technical choices in the original draft. Functional, safety, workflow and traceability requirements remain in force. It does not claim that the current workspace has been migrated or tested.

## Updated Section 42 — Core data model

Use MongoDB collections with Mongoose schemas. Use MongoDB ObjectIds internally and expose stable string IDs through API DTOs if clients need an ID abstraction. Every tenant-owned document includes an indexed organizationId; building-scoped documents also include buildingId. Store observedAt and receivedAt separately in UTC. MongoDB references do not enforce foreign keys, so validate tenant and parent-child ownership in services before every write.

| Collection/model | Core fields and relationships |
|---|---|
| Organization | Name, status, timestamps; tenant root for customer data. |
| User | Normalized unique email, password hash, full name, active state, timestamps. |
| Membership | organizationId, userId, role, optional buildingId, status, timestamps. Separate collection supports multiple org/site memberships. |
| Building | organizationId, name, address, IANA timezone, type, floors, operational contact, status/archive timestamps. |
| Zone | organizationId, buildingId, name and location metadata. |
| Asset | organizationId, buildingId, type, manufacturer/model/serial, zone, install date, criticality and lifecycle status. Retire without deleting history. |
| Sensor/Gateway | organizationId, buildingId, assetId, device identity/type, protocol, unit, expected interval, gateway reference, calibration/last-seen and commissioning state. |
| MetricDefinition | Tenant or approved global metric key, data type, canonical unit, valid range and conversion metadata. |
| TelemetryReading | organizationId, buildingId, assetId, optional sensorId, eventId, source, metric, value, unit, observedAt, receivedAt and quality. Start with a regular collection so a unique organizationId/eventId compound index can enforce idempotency. Evaluate MongoDB time-series collections only after workload measurement and a separate idempotency receipt design. |
| Rule/RuleVersion | Tenant, name, metric, operator, threshold/baseline, evaluation window, sample count, severity, cooldown, asset scope, effective dates, version and enabled state. Immutable version snapshots preserve the version used by an alert. |
| Alert | Tenant/site/asset IDs, rule ID/version, evidence, severity, lifecycle status, timestamps and current owner. |
| AlertTransition | Tenant, alert ID, actor, from/to state, reason, event time and correlation ID. Append-only application path. |
| WorkOrder | Tenant/site/asset IDs, optional alert ID, title/description, priority, assignee/team, due date, state, creator, completion summary and timestamps. |
| MaintenancePlan | Tenant, asset/group, task template, recurrence, next due date, responsible team and generated occurrence key. Defer if outside approved first release. |
| Integration | Tenant/site, vendor/system, read-only connection mode, secret reference, status, last sync and safe error summary. Never store or return raw credentials. |
| Notification | Tenant, event/recipient/channel, delivery state, bounded retry metadata and timestamps. Avoid secrets and unnecessary telemetry payloads. |
| AuditEvent | Tenant, actor, action, target, outcome, time and correlation ID. Restrict access and ordinary-user modification. |
| ReportJob | Tenant, requester, filters, format, status, generation time, data completeness and protected artifact reference. Add when reporting/export is approved. |

### Indexes and tenant isolation

- Unique normalized email on users.email.
- Unique membership scope on userId, organizationId and buildingId, with a deliberate representation for organization-wide scope.
- Unique telemetry event key on organizationId and eventId.
- Query indexes start with organizationId, then common buildingId, status, asset, metric and time fields. Add compound indexes from measured query plans.
- Alerts: organizationId/buildingId/status/createdAt; work orders: organizationId/buildingId/status/dueAt; telemetry: organizationId/assetId/metric/observedAt.
- Apply tenant filters to every read, update, aggregation, export and archive. Derive tenant access from authenticated memberships; never trust tenant IDs in request bodies.
- Keep ObjectId references for unbounded or independently queried entities. Embed only bounded immutable snapshots. Never embed unbounded telemetry or audit histories in parent documents.

Validate same-tenant ownership of every referenced building, asset, rule, user, alert and assignee. Use MongoDB transactions for multi-document workflow mutations where atomicity is required; local and hosted MongoDB must run as a replica set for transactions. Otherwise use idempotent operations and compensating workflows.

## Updated Section 43 — API conventions

Keep versioned REST routes under /api/v1. Preserve resource names and response semantics where practical so clients can migrate independently. Use Express routers, controller/service/repository boundaries, request DTO validation at route boundaries, a consistent error envelope containing code, safe message, requestId and optional field errors, and bounded pagination/filtering/sorting. Serialize explicit response DTOs rather than returning Mongoose documents.

Use JSON and UTC ISO-8601 timestamps. Validate path IDs before queries. Protect sensitive endpoints with rate limits, bounded body sizes and idempotency keys where retries can create duplicate work. Never return stack traces, database errors, secrets or internal query details.

## Updated Section 44 — API surface and compatibility

Retain the PRD starter API surface:

| Method and route | Purpose |
|---|---|
| POST /api/v1/auth/login, GET /api/v1/auth/me | User sign-in and identity |
| GET/POST/PATCH /api/v1/buildings | Scoped building management |
| GET/POST/PATCH /api/v1/assets | Scoped HVAC/elevator asset registry |
| GET /api/v1/assets/{id}/telemetry | Readings and evidence |
| POST /api/v1/telemetry/ingest | Authenticated, validated, idempotent ingestion |
| GET/PATCH /api/v1/alerts, PATCH /api/v1/alerts/{id} | Scoped alert queue and lifecycle |
| GET/POST/PATCH /api/v1/work-orders | Maintenance task lifecycle |
| GET/POST /api/v1/admin/users | Scoped user administration |

Document exact schemas, permissions, scope rules, side effects, idempotency and error codes in API.md before cutover. Keep machine ingestion credentials separate from interactive sessions. Breaking changes require a versioned API change and migration notice.

## Updated Section 45 — Application architecture

Use a Next.js App Router application for UI and an independently deployable Node.js/Express API. Domain logic and persistence stay behind Express services; Next.js components are presentation/server rendering, not a bypass around Express authorization. A same-origin reverse proxy may route /api/v1 to Express, while Express remains the authentication and authorization authority.

**Proposed frontend:** app route segments for overview, buildings, assets, monitoring, alerts, work orders and admin; reusable UI components; typed API client; server-rendered read views where appropriate; client components for forms and workflow controls; explicit loading, empty, stale, partial, forbidden and error states.

**Proposed Express:** src/app.js for middleware/router setup; src/server.js for lifecycle; src/routes/v1; request schemas/validators; controllers; domain services; Mongoose models/repositories; auth/RBAC middleware; error mapping; structured logging/metrics. Keep a modular monolith for the MVP. Split workers only when measured workload or reliability requires it.

**Flow:** Next.js UI → Express /api/v1 → authentication and tenant-scope middleware → services → Mongoose → MongoDB. Approved gateways use a read-only ingestion boundary. No MVP path writes commands to equipment or elevator safety systems.

## Updated Section 46 — IoT and protocol integrations

Start with a simulator and documented REST ingestion as the original PRD specifies. Integrations use approved read-only methods. MQTT, BACnet or Modbus gateways depend on confirmed site hardware, vendor permission, point mapping and a safe test environment. Distinguish simulated, measured, estimated and predicted values. Do not claim an OEM integration exists until tested against the supported interface.

## Updated Section 47 — Authentication, RBAC, security and privacy

Preserve the original roles: Platform Super Admin, Organization Admin, Building Admin, Facility Manager, Technician, Read-only Owner and Integration Service Account. Roles grant actions; memberships determine organization/building scope. Deny by default. Enforce permission and tenant checks on every request, including ObjectId lookups, aggregations, bulk imports and exports. Test cross-tenant and cross-building ID substitution.

Use a mature password-hashing library (Argon2id preferred), short-lived signed sessions, secure transport, key rotation, expiry and privileged-role MFA before production. Store secrets only in a managed secret store or environment configuration; never store raw secrets in MongoDB, logs or API responses. Use Helmet, strict origin policy, request/body limits, rate limiting, NoSQL-injection-safe query construction, output encoding, dependency scanning and secure upload controls. Never accept raw Mongo query operators from clients.

Audit login failures, membership/role changes, sensitive configuration, alert/work-order transitions and exports without logging passwords, tokens, secrets or unnecessary telemetry. Legal obligations, retention, residency, incident response, recovery targets and at-rest encryption configuration remain deployment decisions. Do not claim certifications without evidence.

## Updated Section 48 — Deployment, environment and scalability

Deploy Next.js and Express as Node-compatible services with TLS termination, health/readiness checks, structured logs, correlation IDs and metrics. Use a managed MongoDB deployment in the region selected by the manager; do not assume a provider or region. Local development may use a replica-set-enabled MongoDB container. Keep .env.example to placeholder names and never commit credentials or production data.

Validate configuration at process startup and fail closed for missing secrets or invalid production settings. Keep development/test/production databases and credentials separate. Measure provisional API latency, ingestion throughput, queue lag and alert latency under an agreed pilot profile. Use pagination, bounded aggregation pipelines, measured compound indexes, backups and restore tests. Do not claim scale or near-real-time timing before measurement.

## Updated Sections 50–53 — Failure handling, observability, QA and done criteria

- Represent missing, stale, duplicate, late, out-of-order, future and out-of-range readings as explicit quality conditions. Never convert missing to zero or present stale data as current.
- Use safe error envelopes and correlation IDs; make partial integration failures visible to scoped admins.
- Test schemas/services/APIs, tenant isolation, privilege escalation, idempotency, data migration scripts, pipeline, accessibility, browser journeys and performance. Simulator cases cover normal, abnormal, missing, stale, duplicate and out-of-order readings.
- Critical E2E remains: onboard tenant/building/asset/sensor; ingest; trigger rule; create alert; acknowledge; create/assign work order; complete/verify; confirm audit and report.
- A requirement is done only after implementation, review, tests, documentation and a demonstrable acceptance result. No high/critical security issue may remain open at release.

## Updated Section 54 — Phases and release boundary

Keep the original sequence: Phase 0 discovery; Phase 1 authentication, tenant model, buildings and assets; Phase 2 simulated/approved telemetry and deterministic rules; Phase 3 alerts, notifications and work orders; Phase 4 pilot integration; Phase 5 validated predictive analytics. The stack changes technology only; it does not change business priorities. ML and real protocol/OEM integrations remain deferred unless dependencies are approved.

## Updated Sections 55–58 — Acceptance, open decisions and risks

Keep Appendix A IDs exactly as supplied: AUTH-01, TEN-01, BLD-01, AST-01, TEL-01, ANM-01, ALT-01, WO-01, ADM-01 and RPT-01. Stack migration does not change these IDs or their business requirements. Port acceptance tests to Node/Mongoose and preserve observable behavior where practical.

Original open questions remain: target customer/pilot size, equipment types, elevator OEM/controller and approved data access, sensors versus simulator, roles/scopes, cloud/region, notifications, security/privacy/retention, MVP acceptance and domain reviewer. New technical assumptions requiring approval: MongoDB topology/replica set, managed provider/region, session delivery model, migration cutover window and whether demo data must be carried forward. The stack mandate itself is not an open choice.

Additional risks include document-model denormalization drift, missing cross-collection constraints, unbounded embedded arrays, duplicate data preventing unique-index creation, transactions requiring a replica set, and data loss if conversion lacks backup, dry run, reconciliation and rollback. Never migrate the only copy of project data.

## Original PRD sections retained

All non-conflicting functional material remains applicable: vision, goals/non-goals, safety boundary, personas/journeys, dashboard, building/asset fields, sensor/gateway requirements, telemetry quality, HVAC/elevator signals, deterministic detection, alert lifecycle, notifications, work orders, technician UX, preventive maintenance, reporting, admin, audit, accessibility, performance, glossary, references and Appendix B review checklist. This amendment does not make deferred features MVP scope or resolve stakeholder questions.
