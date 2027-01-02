# Audit Log Context

**Gathered:** 2027-01-02
**Spec:** `.specs/features/audit-log/spec.md`
**Status:** Draft PR pending owner approval (do not start Design or Tasks yet)

---

## Feature Boundary

Introduce an append-only `audit_logs` table in Postgres capturing who did what across auth/sessions (including public signup), users, roles, permissions, and feature flags. Provide immutable read-only query endpoints (`GET /api/v1/audit-logs` and `GET /api/v1/audit-logs/:id`) gated by `AUDIT_LOG_ENABLED` and `ADMIN` / `audit:read`, with 90-day retention cleanup via `CleanableRepository`. Keep `auth.login_audits`, `LoginAuditListener`, `LOGIN_AUDIT_RETENTION_DAYS=90`, and all ElastAlert log contracts completely untouched.

---

## Implementation Decisions

### Storage & Coexistence with `auth.login_audits` (Q1)

- Store audit trail rows strictly in a new Postgres table `audit_logs` with no hard foreign keys on `actorId` or `resourceId` so historical records survive soft-delete or physical deletion.
- Do not emit extra audit logs to Pino / Elasticsearch. Log only persistence errors when writing to Postgres fails.
- Leave `auth.login_audits` (table, `LoginAuditListener`, cleanup, and `LOGIN_AUDIT_RETENTION_DAYS=90`) completely unchanged.
- **Intentional duplication of login events:** Password login (`SUCCESS`, `FAILED`, `LOCKED`) and OIDC login events are written to **both** `auth.login_audits` and `audit_logs` in v1 so administrators have one unified query table. If the owner prefers to avoid duplication during Draft PR review, login events can be dropped from `audit_logs` without affecting `auth.login_audits`.

### Event Catalog, Async Semantics, and Feature Flag (Q2)

- Write asynchronously (best-effort): persistence errors are logged at `error` level and never fail or roll back the primary operation.
- Gate the feature with `AUDIT_LOG_ENABLED` (default `true`), following the parallel `feature-flags` spec contract: stored in Postgres, toggleable via API without restart, initial value from `.env`, strict boolean validation. When `false`, query endpoints return `404` and disappear from Swagger in real time, and no new rows are written to `audit_logs`.
- Full v1 event catalog:
  - **Auth & Sessions:** password login (`SUCCESS`, `FAILED`, `LOCKED`), OIDC login (`SUCCESS`, `FAILED`, link, provision), refresh token reuse detected, `logout`, `logout-all`, session revocation (`DELETE /api/v1/auth/sessions/:sessionId`), `forgot-password`, `reset-password`, `verify-email`, `verify-email/resend`, and public signup (aligned with parallel spec `public-signup-email`).
  - **Users:** create, update (any field: `name`, `email`, `avatarUrl`, `status`, `password`), soft-delete.
  - **Roles & Permissions:** create, update (including `permissionIds` changes), delete. Always enabled and always audited.
  - **Feature Flags:** every `PATCH /api/v1/feature-flags/:key` (aligned with parallel spec `feature-flags`) recording `flagKey`, boolean `oldValue`, boolean `newValue`, and who changed it.

### Read-Only Query API & Authorization (Q3)

- `GET /api/v1/audit-logs` with `createPaginationQueryDto` (`page` default `1`, `limit` default `10` max `100`, `sortBy` whitelist defaulting to `createdAt`, `sortOrder` default `desc`).
- `GET /api/v1/audit-logs/:id` with UUID validation (`404` if not found).
- No `POST`, `PATCH`, `PUT`, or `DELETE` routes (100% immutable via API).
- Protected by `@Roles('ADMIN')` OR explicit permission `audit:read` (`PolicyGuard` OR semantics; `401` unauthenticated, `403` unauthorized).
- Seven optional filters: `actorId`, `action`, `resourceType`, `resourceId`, `correlationId`, `from`, `to` (ISO-8601, returning `400` when `from > to`).

### Actor Identification & LGPD/PII Hygiene (Q4)

- `actorId` and `actorType` are always non-null (`actorType`: `USER | API_KEY | SYSTEM | ANONYMOUS`). When no user is authenticated, use deterministic identifiers (`'anonymous'`, `'system'`, `'api-key:<scope>'`).
- Enrich `RequestContext` so `ipAddress`, `userAgent`, and `correlationId` are captured automatically for HTTP requests and scheduled jobs.
- `metadata` keeps only changed field names (`changedFields`) and safe non-personal values (`status`, `roleIds`, `permissionIds`, `flagKey`, boolean `oldValue`/`newValue`, `provider`, `reason`). Never store passwords, hashes, tokens, API keys, secrets, or raw PII (`email`, `name`, `avatarUrl`).

### Retention & Invariants (Q5)

- `AUDIT_LOG_RETENTION_DAYS` (positive integer, default `90`) drives automatic deletion via `CleanableRepository`, reusing the periodic `AuthCleanupScheduler` and `POST /api/v1/auth/cleanup` under the existing distributed lock.
- Enforces invariants `N1`–`N5` defined in `spec.md`.

### Agent's Discretion

- Exact naming of action string constants (e.g., `auth.login.succeeded`, `users.updated`, `roles.deleted`, `feature_flags.updated`) and `resourceType` values, to be finalized in Design.
- Exact `sortBy` whitelist entries beyond the default `'createdAt'`.
- Exact table schema column types (`jsonb` for `metadata`, B-tree indexes for the 7 filters + `createdAt`), to be finalized in Design.

### Declined / Undiscussed Gray Areas → Assumptions

- Deterministic non-user `actorId` string format (`'anonymous'`, `'system'`, `'api-key:<scope>'`) — logged as an assumption in `spec.md` (`y - Q4 delegated`).
- Pagination default ordering (`createdAt desc`, `limit <= 100`) — matches existing `createPaginationQueryDto`.
- Intentional duplication of login events in both `auth.login_audits` and `audit_logs` — logged explicitly for owner confirmation on the Draft PR.

---

## Specific References

- Owner decisions via Zeus (`msg_9c827b6dca4a`, 2027-01-02).
- Existing codebase conventions from `origin/develop` (`926c363`): `RequestContext`, `EventEmitterPublisher`, `CleanableRepository`, `AuthCleanupService`, `createPaginationQueryDto`, `logger.config.ts`, `elastalert/rules/`.
- Sibling parallel specs referenced for contract alignment: `feature-flags` and `public-signup-email`.

---

## Deferred Ideas

- Multi-tenant / organization-scoped audit isolation (paused).
- Extra audit event export to Pino / Elasticsearch (discarded in Q1).
- Migrating or deprecating `auth.login_audits` (kept intact in Q1).
- Self-service endpoint `GET /api/v1/audit-logs/me`, CSV/PDF export, admin UI, and cryptographic hash-chaining.
