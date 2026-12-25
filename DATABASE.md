# MongoDB and Mongoose data design

**Status:** Mongoose schemas, tenant indexes, connection readiness and replica-set transaction capability detection are implemented in `backend/src`. The API integration suite passes against an ephemeral replica set and verifies persistence after reconnect; no persistent developer/production Mongo URI is configured on this host.

## Tenant model

Every tenant-owned document has indexed organizationId. Building-scoped documents also carry buildingId for scoped filters and compound indexes. Do not trust tenant identifiers from request bodies; resolve them from authenticated memberships. A Mongoose reference does not enforce a foreign key, so services validate same-tenant ownership of referenced documents before reads and writes.

Membership is a separate collection so users may belong to multiple organizations and have different site scopes. API response DTOs never expose password hashes or secret references.

## Collections

| Collection | Important fields / links | Design notes |
|---|---|---|
| organizations | name, status, timestamps | Tenant root; implemented |
| users | normalized email, passwordHash, name, active, platformRole | Unique normalized email index; implemented |
| memberships | organizationId, userId, role, buildingId, active | Unique scope index; server-side RBAC source; implemented |
| onboardingRequests | contactName, normalized email, organizationName, requested building count, equipment types, message, status, reviewer/time | Pre-tenant intake record; no organization or login is created automatically; implemented |
| onboardingRequests | contactName, normalized email, organizationName, requested building count, equipment types, message, status, reviewer/time | Pre-tenant intake record; no organization or login is created automatically; implemented |
| buildings | organizationId, address, timezone, floors, contact, status | Archive instead of hard delete; implemented |
| zones | organizationId, buildingId, name | Optional location grouping |
| assets | organizationId, buildingId, type, manufacturer/model/serial, zone, installDate, criticality, status | Preserve retired equipment history; implemented |
| sensors | tenant/site/asset IDs, device identity, protocol, metric/unit/cadence, calibration, lastSeen | Sensor condition differs from equipment condition |
| gateways | organizationId, buildingId, vendor/protocol, status, last sync, secretRef | Never return stored secret |
| metricDefinitions | metric key, data type, canonical unit, range/conversion | Establish canonical metric profile |
| telemetryReadings | tenant/site/asset/sensor IDs, eventId, source, metric/value/unit, observedAt/receivedAt, quality | Regular collection with unique tenant event index; implemented |
| rules | organizationId, name, enabled version references | Current implementation stores threshold/operator/version on the rule |
| ruleVersions | immutable rule body, effective dates, approver/change reason | Preserve version evaluated by alert |
| alerts | organization/site/asset/rule IDs, evidence, severity, status, timestamps | Current state snapshot; implemented |
| alertTransitions | alertId, actor, from/to, reason, time | Append-only event history; implemented |
| workOrders | organization/site/asset/alert IDs, assignee, priority, due date, status, summary | Implemented; status/assignment audit detail remains to be expanded |
| maintenancePlans | tenant/asset group, template, recurrence, next due, occurrence key | Defer if not approved MVP |
| integrations | vendor, site scope, mode, secretRef, health, safe error | Read-only unless explicitly approved |
| notifications | event, recipient/channel, delivery state, retry metadata | Provider and channels remain open |
| auditEvents | tenant, actor, action, target, outcome, time | Implemented for key writes; access/viewer/retention controls remain |
| reportJobs | tenant, requester, filters, format, completeness, artifactRef | Add when exports are approved |

## Index plan

- users: unique normalized email.
- memberships: unique userId + organizationId + building scope; define how null organization-wide scope participates in uniqueness.
- onboardingRequests: status + createdAt for platform review, email + createdAt for contact history; public intake is rate limited and stores only submitted onboarding details.
- onboardingRequests: status + createdAt for platform review, email + createdAt for contact history; public intake is rate limited and stores only submitted onboarding details.
- telemetryReadings: unique organizationId + eventId; query index organizationId + assetId + metric + observedAt.
- alerts: organizationId + buildingId + status + createdAt.
- workOrders: organizationId + buildingId + status + dueAt.
- Other tenant queries begin with organizationId and commonly include buildingId/status. Build/refine from measured query plans.

If a future MongoDB time-series collection is used, its index restrictions may prevent the compound uniqueness required for ingestion deduplication. Keep a regular ingestion-receipt collection with unique organizationId/eventId and define transaction/compensation behavior first.

## Validation and transactions

Mongoose schema validation is a persistence boundary, not the only validation boundary. Validate request DTOs in Express, validate same-tenant references in services, allow-list sort/filter fields, and never pass arbitrary client objects to Mongoose query operators. Use explicit projections and DTO serialization.

Transactions require a replica set. Use a transaction for multi-document operations whose partial completion breaks safety/audit/maintenance invariants. Otherwise make operations idempotent and define retries/compensation. Test against the same MongoDB topology used for the pilot.

## Migration and retention

Do not convert data destructively in place. First inventory SQLite/PostgreSQL files and records, create a backup, and identify duplicates/invalid relationships. Write a versioned migration script with dry-run counts, deterministic ID mapping, tenant/reference reconciliation, checkpointing, resumability and post-import verification. Keep the source untouched and read-only until cutover approval and rollback rehearsal.

Retention, deletion/offboarding, residency, TTL, partitioning/sharding and backup/recovery targets remain open PRD decisions. Do not add TTL deletion until policy and legal obligations are known.
