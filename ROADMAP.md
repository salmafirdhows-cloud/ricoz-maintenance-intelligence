# MVP scope and development roadmap

## Source interpretation

The only supplied source is **Predictive HVAC & Elevator Maintenance SaaS PRD v1.0, Working Draft** (prepared 7 Dec 2026, marked for manager/domain-expert review). It provides ten starter IDs in Appendix A, not a complete uniquely-IDed MUST/MVP backlog. This roadmap retains those IDs and maps the detailed scope to them. Acceptance statements below are implementation criteria derived from documented requirements; they are not represented as new stakeholder-approved product requirements.

The MVP boundary is Phases 1–3 of section 54: authentication/tenant/building/asset, simulated or approved telemetry plus deterministic rules, then alerts and work orders. Phase 4 pilot integration and Phase 5 validated prediction are deferred. The discovery checklist and management approvals remain open; development defaults below are not product-owner sign-off.

## Previous technical defaults (superseded 2026-12-12)

The defaults in this historical section describe the first scaffold and are no longer valid for new implementation work. The manager-mandated target is Next.js, Node.js/Express.js, MongoDB/Mongoose, and Git/GitHub. See PRD_v1.0_Stack_Amendment.md and STACK_MIGRATION_PLAN.md. Keep this section for traceability; do not treat it as the current architecture.

- React + TypeScript + Vite client; FastAPI/Python API; SQLAlchemy relational persistence; versioned REST API.
- SQLite for no-install local development and PostgreSQL 16 for the pilot/deployment profile. Keep model types portable and review migrations before shared/production data.
- Modular monolith; synchronous app APIs and rule evaluation for the first demonstrator. Defer queue/workers until measured ingestion needs justify them.
- Signed 30-minute bearer access token, Argon2 password hashing, environment-provided signing key. Browser token remains in memory. Bootstrap the first org/admin from env only; no default account is checked into source.
- Initial roles: Organization Admin, Building Admin, Facility Manager, Technician, Read-only Owner. Scope is organization membership plus optional building assignment. Platform Super Admin and machine account are reserved pending platform-operations and integration decisions.
- Simulator submits clearly labelled test readings through the same authenticated ingestion API. Elevator monitoring stays read-only; equipment control, elevator movement/doors/brakes/rescue/safety functions are excluded.
- MVP status display never says “safe”, “certified” or “healthy” without a defined rule and evidence. Dashboard health is “Not assessed” in this increment.

## Measurable modules

| Order / module | Requirements | Frontend | Backend | Database | APIs | Acceptance / test evidence | Dependencies |
|---|---|---|---|---|---|---|---|
| 1. Project foundation | API conventions, modular monolith, security baseline | Next.js App Router shell, TypeScript build | Express app, safe errors, request IDs | Mongoose schemas/indexes; MongoDB | `/health/live`, `/api/v1/health/ready` | Frontend/backend build and lint; readiness reflects MongoDB state; no secrets in repo | None |
| 2. Identity and tenant isolation (`AUTH-01`, `TEN-01`) | Secure sign-in, tenant ownership, roles/scopes, deny-by-default | Sign-in, active tenant label, scoped navigation | Argon2id hashes, signed access tokens, membership context and route authorization | organizations, users, memberships | `/auth/login`, `/auth/me`, `/organizations` | Valid login succeeds; anonymous denied; cross-tenant/building access denied | 1 |
| 3. Building registry (`BLD-01`) | Scoped building create/view/update/archive, timezone, address, archive preserves history | Building form/list, empty state | Tenant-constrained CRUD and permission checks | buildings with organizationId indexes; service-level parent checks | `/buildings`, `/buildings/{id}`, archive action | Required fields validated; tenant/building scope enforced; archive keeps record | 1, 2 |
| 4. Asset registry (`AST-01`) | HVAC/elevator asset type, identity, location, criticality, lifecycle | Asset form/list with building/type | Building ownership checked; scoped asset access; update and retire | assets with tenant/site ObjectId references and indexes | `/assets`, `/assets/{id}`, retire action | Cannot attach asset across tenant/site; invalid type rejected; retired record remains readable and is excluded from active lists | 2, 3 |
| 5. Telemetry and rules (`TEL-01`, `ANM-01`) | Timestamped reading, duplicate/late/future handling, deterministic configurable threshold; simulator | Simulator clearly labelled; rule setup; recent records/alert results | Validate scope/schema/time; idempotent event; persist UTC; evaluate versioned rule reference; explain reason; deduplicate active condition | telemetryReadings, rules with version field, indexes/unique tenant event key | `/telemetry/ingest`, `/assets/{id}/telemetry`, `/rules` | Reading persists; duplicate returns 409; threshold creates one explainable alert; malformed/future/unauthorized input rejected | 2–4 |
| 6. Alert lifecycle (`ALT-01`) | Explainable alerts; acknowledged != resolved; dismissal reason; transition audit | Alert queue, acknowledge/resolve actions | Scoped transitions, required dismissal reason, actor audit | alerts, alertTransitions, auditEvents | `/alerts`, `/alerts/{id}` | Transition appears after reload; dismissal without reason fails; wrong tenant cannot see it | 5 |
| 7. Work orders (`WO-01`) | Manual/alert-origin task, assignment, status and completion, manager verification | Create from alert, list/status update, completion summary | Validate asset/alert/assignee same tenant; technician scope; require completion summary | workOrders with tenant/site ObjectId references | `/work-orders`, `/work-orders/{id}`, `/work-orders/{id}/assign` | E2E task created and completed; no cross-tenant assignment; closure requires evidence | 3–6 |
| 8. Dashboard and admin foundation (`ADM-01`) | Database-backed site/assets/alerts/work-order summary; scoped user provisioning | Live counts, no fake health score, admin users page, status/empty/error states | Aggregate scoped data; role assignment limited by admin authority; audit actions | compound tenant/site indexes and auditEvents | `/dashboard`, `/admin/users` | Counts match persisted records; users receive only allowed roles/building scope; forbidden role escalation denied | 2–7 |
| 9. Deferred MVP-adjacent reporting (`RPT-01`) | Permission-aware reporting/exports starter ID | None in current demonstrator | Not implemented | No report job yet | None | Future criterion: filtered export audited and permission-scoped | 2–8 |

## PRD coverage and decisions

- **Product/workflows:** portfolio workspace; core journey is site → asset → telemetry evidence → alert acknowledgement → work order → technician completion → manager verification. The current UI supports most of this path; verification/assignment history are incomplete.
- **Architecture:** PRD candidate components include a web client, backend API, identity, database, telemetry ingestion, rules/analytics, queue, notification worker, object store and observability. The demonstrator consolidates these into a Next.js client, Express modular monolith and MongoDB/Mongoose. Queues and managed services are deferred until scale/integration decisions.
- **Data entities:** Organization → Building → Asset; User → Membership → Organization/building scope; Asset → TelemetryReading, Alert, WorkOrder; Rule → Alert; AuditEvent references actor/tenant/target. Mongoose refs do not enforce foreign keys; services validate same-tenant ownership. PRD also lists Zone, AssetType, Sensor, Gateway, MetricDefinition, RuleVersion, MaintenancePlan, Integration, Notification and ReportJob; these remain deferred or represented minimally until approved MVP use cases require them.
- **API/security:** `/api/v1`, UTC ISO timestamps, boundary validation, safe errors, opaque IDs, Mongo indexes, tenant filtering, event deduplication and endpoint permission checks. Production TLS, encryption at rest, managed secrets, MFA, session revocation, audit immutability, retention, data residency, incident response and recovery targets need deployment-specific decisions.
- **Notifications/admin:** in-app alert visibility only; email/SMS/push, delivery status/escalation policies, invitations, configuration preview/versioning and global platform admin are deferred.
- **Monitoring:** user-provided simulated readings are distinguishable from integrations; no equipment writes or elevator safety controls. HVAC profile coverage, elevator OEM/controller data, metrics, units, cadence, freshness thresholds and approved interface remain open.
- **Future:** real integration pilot, ML/prediction, maintenance plans, advanced reports/exports, attachments/offline mode, and broad analytics are deferred pending data and stakeholder validation.

## Open decisions (manager/domain expert)

1. Target pilot customer, buildings/sites, and scale.
2. MVP HVAC equipment types and metric/unit profiles; elevator OEM/controller and approved read-only access.
3. Pilot data source, sample dataset, sampling intervals, freshness/alert timing, retention, data residency and backup objectives.
4. Confirm role matrix and whether facility-manager/technician scope is building-only; approve user provisioning and invite process.
5. Confirm alert thresholds, duration/sample windows, cooldown/reopen behavior, status transitions, notification routing and accountable maintenance owner.
6. Confirm cloud/provider/region, TLS, encryption, MFA, applicable obligations, security review, incident handling and operational acceptance gate.
7. Decide whether reports/export are required for the MVP; identify required KPIs and definitions.
8. Name product owner and HVAC/elevator domain reviewer to approve this working-draft interpretation.

## Risks

Restricted OEM data and poor sensor quality can block integrations or mislead operators; representative telemetry and failure labels are not supplied; weak thresholds can generate false positives; multi-tenant scope bugs can expose data; unconfirmed maintenance ownership can strand alerts; incomplete retention/security decisions block a real pilot. The demo does not claim predictive accuracy or certified safety status.
