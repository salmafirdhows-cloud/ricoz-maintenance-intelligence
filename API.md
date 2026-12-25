# API contract and migration notes

**Status:** Implemented route inventory for the Express API in `backend/src/routes`. The vertical-slice integration suite passes against MongoDB replica-set mode. Full requirement credit still requires the remaining UI and acceptance paths listed in `DEVELOPMENT_PROGRESS.md`.

## Conventions

- Base path: /api/v1.
- JSON input/output; UTC ISO-8601 timestamps.
- Authentication and tenant membership are checked in Express middleware and services.
- Use explicit DTOs, not raw Mongoose documents.
- Safe error envelope: code, message, requestId, optional field errors.
- Bounded pagination; allow-listed filters and sorting.
- Validate ObjectId path values and return safe 400 responses for malformed IDs.
- Never accept organizationId in a request body as proof of access.

## Required routes

| Method | Path | Purpose | Permission/scope |
|---|---|---|---|
| POST | /api/v1/auth/login | Sign in | Public, rate limited |
| POST | /api/v1/auth/logout | Client ends token session | Authenticated; token is not server-revoked |
| GET | /api/v1/auth/me | Current user and memberships | Authenticated |
| POST | /api/v1/onboarding-requests | Submit an organization onboarding request | Public, validated and rate limited; does not create an organization or user |
| GET/PATCH | /api/v1/admin/onboarding-requests | List/review customer requests | Platform super admin only |
| POST | /api/v1/onboarding-requests | Submit organization onboarding request | Public, validated and rate limited; does not create an organization or user |
| GET/PATCH | /api/v1/admin/onboarding-requests | List/review customer requests | Platform super admin only |
| GET | /api/v1/organizations | Organizations available to current user | Membership |
| GET/POST | /api/v1/buildings | List/create buildings | building.view / building.manage; tenant scope |
| GET/PATCH/POST archive | /api/v1/buildings/:id | Read/update/archive building | Permission + site scope |
| GET/POST | /api/v1/assets | List/register equipment | asset.view / asset.manage; tenant/site scope |
| GET/PATCH/POST retire | /api/v1/assets/:id | Read/update/retire asset | Permission + site scope |
| GET | /api/v1/assets/:id/telemetry | Read bounded history | telemetry.view + asset scope |
| POST | /api/v1/telemetry/ingest | Ingest validated reading | Dedicated integration credential or simulator role |
| GET/POST/PATCH | /api/v1/rules | List/configure/version rules | rule.view / rule.manage |
| GET/PATCH | /api/v1/alerts, /api/v1/alerts/:id | List and transition alerts | alert.view / alert.acknowledge / alert.manage |
| GET/POST | /api/v1/work-orders | List/create tasks | workorder.view / workorder.create |
| PATCH | /api/v1/work-orders/:id | Update status/completion | Assignee or workorder.manage |
| POST | /api/v1/work-orders/:id/assign | Assign scoped technician/team | workorder.assign |
| GET/POST | /api/v1/admin/users | List/provision organization users | user.view / user.manage; cannot exceed authority |
| GET | /api/v1/dashboard | Scoped operational counts/trends | dashboard.view |
| GET | /api/v1/reports | Approved report queries | report.view; export is separately permissioned/audited |

The PRD Appendix A candidates include auth/login, me, buildings, assets, asset telemetry, telemetry/ingest, alerts, alert acknowledge, work-orders and admin/users. Implemented routes preserve these resource boundaries; rule configuration, archive/retire and assignment support the workflow. Report export is not implemented. Confirm remaining field/status-code parity against PRD acceptance before cutover.

Public self-service registration is not supported. The landing page submits an onboarding request; the request is stored as pending and reviewed by a platform administrator. Review does not automatically create a tenant or grant access. The public request path does not accept credentials or tenant context.

Public self-service registration is not supported. The landing page submits an onboarding request; the request is stored as pending and reviewed by a platform administrator. Review does not automatically create a tenant or grant access. The public request path does not accept credentials or tenant context.

## Ingestion and workflow behavior

Ingestion checks metric schema/unit, timezone-aware timestamps, allowed future skew, asset/site/tenant ownership and duplicate event key. Return a stable duplicate response; never create a second reading/alert for the same idempotency key. Preserve raw measured values and quality metadata; do not fill missing values with zero.

Alert transitions are auditable. Acknowledged means seen, not fixed. Dismissal requires a reason. Resolution and work-order completion remain separate unless explicitly linked. Work-order completion requires a completion summary; verification/reopen remains a manager action.

## Compatibility work

Before cutover, compare each Express route's fields, status codes, error envelope, pagination, permissions and side effects against the current API. Preserve API version and IDs where practical. Add contract tests for both implementations during transition; remove the old API only after acceptance and approval.
