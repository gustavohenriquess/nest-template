# Audit Log (Who Did What) Specification

## Problem Statement

Today, `nest-template` records only authentication attempts in `auth.login_audits` (with no read API). Administrative and security-critical mutations across auth/sessions, users, roles, permissions, and feature flags leave no queryable record of who changed what, when, or under which correlation ID. This feature introduces an append-only `audit_logs` table in Postgres, automatic best-effort capture across the v1 event catalog, and a read-only query API gated by `AUDIT_LOG_ENABLED`.

## Goals

- [ ] Persist every mutating or security-critical action in the v1 catalog to `audit_logs` in Postgres with non-null `actorId`, `actorType`, `ipAddress`, `userAgent`, `correlationId`, and LGPD-safe `metadata`.
- [ ] Expose immutable, paginated, filterable read-only query endpoints (`GET /api/v1/audit-logs` and `GET /api/v1/audit-logs/:id`) restricted to `ADMIN` or `audit:read`.
- [ ] Enforce a 90-day configurable retention policy (`AUDIT_LOG_RETENTION_DAYS`) through the existing `CleanableRepository` cleanup job while preserving `auth.login_audits` and all ElastAlert log contracts untouched.

## Out of Scope

| Feature | Reason |
| --- | --- |
| Multi-tenant / organization-scoped audit isolation | Paused; single-tenant template scope for v1 |
| Extra audit event logging to Pino / Elasticsearch | Discarded in Q1; Elastic keeps receiving existing application logs only |
| Migrating or removing `auth.login_audits` | Kept fully intact in Q1 (`LoginAuditListener`, cleanup, `LOGIN_AUDIT_RETENTION_DAYS=90`) |
| Self-service user query (`GET /api/v1/audit-logs/me`) | Only `ADMIN` or `audit:read` query endpoints are in scope for v1 |
| CSV/PDF export, UI screens, or cryptographic hash-chaining | Not requested for v1 |

---

## Must never

| # | Must never | Criterion |
| --- | --- | --- |
| N1 | Any API endpoint edits or deletes audit log records (immutable via API; purged only by retention job) | AUDIT-06, AUDIT-22 |
| N2 | Passwords, hashes, tokens (access/refresh/reset/verification/OIDC), API keys, secrets, or raw PII values (`email`/`name`/`avatarUrl` diffs) are persisted in `audit_logs` or emitted in audit error logs | AUDIT-02, AUDIT-05 |
| N3 | Callers without `ADMIN` role or `audit:read` permission read `GET /api/v1/audit-logs` or `GET /api/v1/audit-logs/:id` | AUDIT-20, AUDIT-21 |
| N4 | Any existing ElastAlert rule contract (`Refresh token reuse detected`, `Account locked after repeated login failures`, etc.) or `auth.login_audits` table/listener/cleanup breaks | AUDIT-01, AUDIT-28, AUDIT-29 |
| N5 | With `AUDIT_LOG_ENABLED` disabled, any query route stays exposed (`404` and hidden from Swagger) or any new row is written to `audit_logs` | AUDIT-24, AUDIT-25 |

## External behavior

None - this feature persists audit records strictly inside the internal Postgres database and emits no calls to external providers or extra logs to Elasticsearch.

## Assumptions & Open Questions

Only objective defaults not specified word-for-word in the owner answers are recorded here. Product decisions live verbatim in `## Answers`.

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Deterministic `actorId` values without authenticated user | `'anonymous'` for `ANONYMOUS`, `'system'` for `SYSTEM`, `'api-key:<scope>'` (e.g., `'api-key:cleanup'`) for `API_KEY` | Satisfies non-null `actorId`/`actorType` rule from Q4 without inventing synthetic UUIDs | y - Q4 delegated |
| Default sort order and `sortBy` whitelist on `GET /api/v1/audit-logs` | `sortBy` default `'createdAt'`, `sortOrder` default `'desc'`, `limit` default `10` (max `100`) | Matches `createPaginationQueryDto` in `src/core/dto/pagination-query.dto.ts` | y - Q3 |
| Date-range filter validation | `from` and `to` accept ISO-8601 timestamps; `from > to` returns `400 Bad Request` | Explicit Q3 requirement for safe interval queries | y - Q3 |
| Intentional login duplication across `login_audits` and `audit_logs` | Login events (password success/fail/lockout and OIDC) are written to both `auth.login_audits` and `audit_logs` in v1 | Q1 keeps `auth.login_audits` untouched while Q2 requests the full catalog in `audit_logs` for unified querying; owner may remove login events from `audit_logs` during Draft PR review | y - Q1 |
| Parallel spec references (`feature-flags`, `public-signup-email`) | `AUDIT_LOG_ENABLED` contract and `public-signup-email` / `PATCH /api/v1/feature-flags/:key` events align with the sibling Draft specs | Ensures unified contract when specs move to Design/Execute in parallel | y - Q2 |

**Open questions:** none - all resolved or logged above (required before the spec is confirmed).

## Answers

- Q1 Storage and Elastic ("Somente tabela audit_logs no Postgres, sem log extra no Pino/Elastic, auth.login_audits intocado, duplicação intencional de logins documentada"): "Grava apenas na nova tabela audit_logs no Postgres (sem FK rígida em actorId/resourceId para preservar histórico após exclusão/soft-delete). Sem log extra de auditoria no Pino/Elastic (apenas logs de erro se falhar a escrita no Postgres; preservar 100% os logs existentes usados pelo ElastAlert). auth.login_audits fica totalmente intocado (tabela, LoginAuditListener, limpeza e LOGIN_AUDIT_RETENTION_DAYS=90 permanecem como estão). Os eventos de login (sucesso, falha, lockout, OIDC) entram também em audit_logs para unificar a consulta." - criteria AUDIT-01, AUDIT-07, AUDIT-08, AUDIT-28, AUDIT-29 / N4
- Q2 Catalog, async best-effort, and flag ("Catálogo completo v1 + assíncrono best-effort + AUDIT_LOG_ENABLED"): "Gravação em segundo plano (assíncrona, best-effort): erro ao persistir no banco é registrado em log de erro, mas nunca falha nem reverte a operação principal do usuário. Flag AUDIT_LOG_ENABLED (default true) segue o contrato do SPEC paralelo feature-flags (guardada no Postgres, alterável pela API sem reiniciar, valor inicial no .env, validação estrita; desligada = rotas de consulta retornam 404, somem do Swagger em tempo real e nenhum registro novo é gravado em audit_logs). Catálogo completo v1: Auth & Sessões (incl. cadastro público de public-signup-email), Usuários, Papéis e Permissões (sempre ligados, sempre auditados), Feature Flags (PATCH /api/v1/feature-flags/:key)." - criteria AUDIT-02, AUDIT-07, AUDIT-08, AUDIT-09, AUDIT-10, AUDIT-11, AUDIT-12, AUDIT-13, AUDIT-14, AUDIT-23, AUDIT-24, AUDIT-25 / N5
- Q3 Read-only query API ("Consulta somente leitura com 7 filtros e RBAC"): "GET /api/v1/audit-logs (paginação padrão createPaginationQueryDto, limit <= 100, sortBy default createdAt desc) e GET /api/v1/audit-logs/:id (UUID). Nenhum endpoint de POST, PATCH, PUT ou DELETE. Protegidos por @Roles('ADMIN') ou permissão explícita audit:read (PolicyGuard OR; 401 sem auth, 403 sem permissão). 7 filtros na listagem: actorId, action, resourceType, resourceId, correlationId, from, to (validando from <= to e retornando 400 se inválido)." - criteria AUDIT-06, AUDIT-15, AUDIT-16, AUDIT-17, AUDIT-18, AUDIT-19, AUDIT-20, AUDIT-21, AUDIT-22 / N1, N3
- Q4 Actor and LGPD/PII ("Ator sempre preenchido + LGPD/PII"): "actorId e actorType sempre preenchidos (actorType em USER | API_KEY | SYSTEM | ANONYMOUS; nunca nulos — quando não há usuário autenticado, usa identificador determinístico como 'anonymous', 'system' ou identificador da chave de API). Captura automática de ipAddress, userAgent e correlationId (enriquecendo RequestContext). metadata armazena apenas nomes dos campos alterados (changedFields) e valores não-pessoais seguros (status, roleIds, permissionIds, flagKey, oldValue/newValue booleanos, provider, reason). Nunca grava senhas, hashes, tokens, API keys, secrets nem PII bruto (email, name, avatarUrl em before/after)." - criteria AUDIT-03, AUDIT-04, AUDIT-05 / N2
- Q5 Retention and invariants ("Retenção 90 dias + N1-N5"): "AUDIT_LOG_RETENTION_DAYS (inteiro positivo, default 90) com limpeza automática via CleanableRepository (reaproveitando o cleanup periódico e POST /api/v1/auth/cleanup com lock distribuído — única forma de expurgo)." - criteria AUDIT-26, AUDIT-27 / N1, N2, N3, N4, N5

## Implicit-Requirement Dimensions

| Dimension | Resolution |
| --- | --- |
| Input validation & bounds | `AUDIT-15`, `AUDIT-16`, `AUDIT-17`, `AUDIT-18` (UUID param, `limit <= 100`, `page >= 1`, `sortBy` whitelist, ISO-8601 `from`/`to` with `from <= to`, strict boolean env `AUDIT_LOG_ENABLED`, positive int `AUDIT_LOG_RETENTION_DAYS`). |
| Failure / partial-failure states | `AUDIT-02` (best-effort async persistence logs error safely without failing or rolling back the primary mutation). |
| Idempotency / retry / duplicate handling | `AUDIT-27` (retention cleanup via `CleanableRepository` and distributed lock is safe to retry and run repeatedly); login duplication across `login_audits` and `audit_logs` is explicitly documented under Assumptions. |
| Auth boundaries & rate limits | `AUDIT-20`, `AUDIT-21`, `AUDIT-24` (`401` unauthenticated, `403` without `ADMIN` or `audit:read`, `404` and hidden from Swagger when `AUDIT_LOG_ENABLED=false`). Uses existing global throttler rules. |
| Concurrency / ordering | `AUDIT-02`, `AUDIT-27` (independent append-only inserts require no mutation lock; cleanup uses existing distributed lock in `AuthCleanupService`; default query ordering is `createdAt desc`). |
| Data lifecycle / expiry | `AUDIT-26`, `AUDIT-27` (records expire after `AUDIT_LOG_RETENTION_DAYS`, default `90`, purged only by the cleanup job; no hard FK on `actorId`/`resourceId`). |
| Observability | `AUDIT-02`, `AUDIT-28`, `AUDIT-29` (no extra audit logs emitted to Pino/Elastic; error logged on DB write failure without secrets/PII; all existing ElastAlert contracts preserved). |
| External-dependency failure | N/A because this feature touches only the internal Postgres database and invokes no external service. |
| State-transition integrity | `AUDIT-06`, `AUDIT-22`, `AUDIT-25` (append-only records cannot be updated or deleted via API; flag toggle stops new writes without deleting existing history). |

---

## User Stories

### P1: Append-only audit trail persistence

**User Story**: As a security engineer, I want every critical action stored in a dedicated append-only `audit_logs` table with guaranteed actor and request context, so that I can trace who did what even after a resource or user is deleted.

**Why P1**: Without durable, safe, non-blocking persistence there is no audit trail to query or retain.

**Acceptance Criteria**:

1. **AUDIT-01** The system SHALL persist audit trail entries in a new Postgres table `audit_logs` without foreign-key constraints on `actorId` or `resourceId`, while leaving `auth.login_audits`, `LoginAuditListener`, its cleanup, and `LOGIN_AUDIT_RETENTION_DAYS=90` unchanged.
2. **AUDIT-02** IF persisting an audit entry in Postgres fails THEN the system SHALL log an `error` with safe metadata (action, resourceType, actorType, correlationId) without secrets, tokens, or raw PII, and SHALL NOT fail or roll back the primary operation.
3. **AUDIT-03** The system SHALL populate non-null `actorId` and `actorType` (`USER`, `API_KEY`, `SYSTEM`, or `ANONYMOUS`) on every `audit_logs` row, using the user UUID for `USER` and deterministic identifiers (`'anonymous'`, `'system'`, `'api-key:<scope>'`) when no user is authenticated.
4. **AUDIT-04** WHEN an auditable event executes within an HTTP request or scheduled job THEN the system SHALL capture `ipAddress`, `userAgent`, and `correlationId` automatically from the enriched `RequestContext`.
5. **AUDIT-05** The system SHALL store in `metadata` only changed field names (`changedFields`) and safe non-personal values (`status`, `roleIds`, `permissionIds`, `flagKey`, boolean `oldValue`/`newValue`, `provider`, `reason`), and SHALL NOT store passwords, hashes, access/refresh/reset/verification/OIDC tokens, API keys, secrets, or raw `email`/`name`/`avatarUrl` values.
6. **AUDIT-06** The system SHALL enforce append-only immutability on `audit_logs` via the API by exposing no `POST`, `PATCH`, `PUT`, or `DELETE` endpoints for audit records.

**Independent Test**: Trigger a user update and a failed DB write mock; confirm `audit_logs` receives the safe row with non-null actor and context fields, and the primary request still succeeds when audit persistence throws.

---

### P1: Full v1 auditable event catalog

**User Story**: As a compliance auditor, I want authentication, session, user, role, permission, and feature-flag actions recorded in `audit_logs`, so that all critical changes appear in one unified trail.

**Why P1**: A partial trail leaves blind spots in RBAC, account recovery, and runtime flag changes.

**Acceptance Criteria**:

1. **AUDIT-07** WHEN a password login finishes with `SUCCESS`, `FAILED`, or `LOCKED` THEN the system SHALL record a corresponding entry in `audit_logs` (in addition to `auth.login_audits`, intentional duplication for unified querying) with safe status and reason metadata.
2. **AUDIT-08** WHEN an OIDC social login finishes (`SUCCESS` or `FAILED`), links an external identity, or provisions a new user THEN the system SHALL record an entry in `audit_logs` containing `provider` and safe outcome metadata without tokens or raw email.
3. **AUDIT-09** WHEN refresh token reuse is detected, a user logs out (`logout`), logs out of all sessions (`logout-all`), or revokes a session (`DELETE /api/v1/auth/sessions/:sessionId`) THEN the system SHALL record an entry in `audit_logs`.
4. **AUDIT-10** WHEN `forgot-password`, `reset-password`, `verify-email`, `verify-email/resend`, or public signup (aligned with `public-signup-email`) runs THEN the system SHALL record an entry in `audit_logs` without tokens or raw email values.
5. **AUDIT-11** WHEN a user is created, updated (any field: `name`, `email`, `avatarUrl`, `status`, or `password`), or soft-deleted THEN the system SHALL record an entry in `audit_logs` listing `changedFields` on updates without raw PII or password values.
6. **AUDIT-12** WHEN a role is created, updated (including `permissionIds` changes), or deleted THEN the system SHALL record an entry in `audit_logs`.
7. **AUDIT-13** WHEN a permission is created, updated, or deleted THEN the system SHALL record an entry in `audit_logs`.
8. **AUDIT-14** WHEN a feature flag is updated via `PATCH /api/v1/feature-flags/:key` (aligned with `feature-flags`) THEN the system SHALL record an entry in `audit_logs` with `flagKey`, boolean `oldValue`, boolean `newValue`, and the authenticated actor.

**Independent Test**: Execute one representative action from each domain group and confirm each creates an `audit_logs` row with the expected `action`, `resourceType`, `actorId`, `actorType`, and safe `metadata`.

---

### P1: Read-only audit log query API

**User Story**: As an administrator or auditor with `audit:read`, I want to list, filter, and inspect audit log entries via REST endpoints, so that I can investigate incidents and verify compliance.

**Why P1**: Audit logs must be queryable via API without requiring direct database access.

**Acceptance Criteria**:

1. **AUDIT-15** WHEN an authorized caller requests `GET /api/v1/audit-logs` THEN the system SHALL return a paginated response following `createPaginationQueryDto` with `page` (default `1`), `limit` (default `10`, maximum `100`), `sortBy` whitelist (default `'createdAt'`), and `sortOrder` (default `'desc'`).
2. **AUDIT-16** WHEN an authorized caller requests `GET /api/v1/audit-logs/:id` with a valid UUID THEN the system SHALL return the matching `audit_logs` record.
3. **AUDIT-17** WHEN an authorized caller supplies any combination of `actorId`, `action`, `resourceType`, `resourceId`, `correlationId`, `from`, or `to` query parameters on `GET /api/v1/audit-logs` THEN the system SHALL filter results by all supplied parameters using logical AND.
4. **AUDIT-18** IF `from` is later than `to`, a date is not valid ISO-8601, `:id` is not a valid UUID, `limit` exceeds `100`, `page` is less than `1`, or `sortBy` is outside the whitelist THEN the system SHALL return `400 Bad Request`.
5. **AUDIT-19** IF `GET /api/v1/audit-logs/:id` finds no record for a valid UUID THEN the system SHALL return `404 Not Found`.
6. **AUDIT-20** IF an unauthenticated caller requests `GET /api/v1/audit-logs` or `GET /api/v1/audit-logs/:id` THEN the system SHALL return `401 Unauthorized`.
7. **AUDIT-21** IF an authenticated caller lacks both the `ADMIN` role and the `audit:read` permission (checked with `PolicyGuard` OR semantics) THEN the system SHALL return `403 Forbidden`.
8. **AUDIT-22** IF any caller sends `POST`, `PATCH`, `PUT`, or `DELETE` to `/api/v1/audit-logs` or `/api/v1/audit-logs/:id` THEN the system SHALL reject the request because no mutating routes exist.

**Independent Test**: Seed multiple `audit_logs` rows; verify filtering by all 7 parameters, pagination limits, `400` on `from > to`, `404` on missing UUID, `401` without auth, `403` without `ADMIN`/`audit:read`, and `404`/`405` on mutating verbs.

---

### P1: Runtime feature flag (`AUDIT_LOG_ENABLED`)

**User Story**: As a platform operator, I want to toggle `AUDIT_LOG_ENABLED` dynamically via the feature-flags API without restarting the service, so that I can turn the audit trail and its query routes on or off operationally.

**Why P1**: Matches the template feature-flag architecture (`feature-flags` spec) for runtime control.

**Acceptance Criteria**:

1. **AUDIT-23** The system SHALL define `AUDIT_LOG_ENABLED` with default `true`, following the `feature-flags` contract (persisted in Postgres, toggleable via API without restart, initial value from `.env`, strict boolean validation).
2. **AUDIT-24** WHILE `AUDIT_LOG_ENABLED` is `false`, the system SHALL return `404 Not Found` on `GET /api/v1/audit-logs` and `GET /api/v1/audit-logs/:id` and omit both routes from the Swagger document in real time.
3. **AUDIT-25** WHILE `AUDIT_LOG_ENABLED` is `false`, the system SHALL NOT write any new rows to `audit_logs`, while keeping existing `audit_logs` rows and `auth.login_audits` untouched.

**Independent Test**: Toggle `AUDIT_LOG_ENABLED` to `false` via the feature-flags API; confirm `GET /api/v1/audit-logs` returns `404`, Swagger omits the routes, and new mutating actions create no new `audit_logs` rows while `auth.login_audits` still records logins.

---

### P1: Retention cleanup and observability preservation

**User Story**: As a platform operator, I want expired audit logs purged automatically after a configurable retention period without breaking existing alerts or adding duplicate Elastic log noise, so that storage stays bounded and LGPD retention is honored.

**Why P1**: Unbounded growth of IP/User-Agent data violates retention hygiene, and breaking ElastAlert contracts degrades production incident detection.

**Acceptance Criteria**:

1. **AUDIT-26** The system SHALL validate `AUDIT_LOG_RETENTION_DAYS` as a positive integer with default `90` at startup.
2. **AUDIT-27** WHEN the periodic cleanup scheduler or `POST /api/v1/auth/cleanup` executes THEN the system SHALL delete `audit_logs` rows older than `AUDIT_LOG_RETENTION_DAYS` days through `CleanableRepository` under the existing distributed lock, safely handling concurrent runs and retries.
3. **AUDIT-28** The system SHALL NOT emit extra audit-event logs to Pino or Elasticsearch for recorded `audit_logs` rows; only persistence failures are logged at `error` level.
4. **AUDIT-29** The system SHALL preserve all existing ElastAlert log strings and attributes (`Refresh token reuse detected`, `Account locked after repeated login failures`, `/api/v1/auth/login` `401`, etc.) without regression.

**Independent Test**: Insert one row older than `AUDIT_LOG_RETENTION_DAYS` and one newer row, run `POST /api/v1/auth/cleanup`, and confirm only the expired row is deleted while existing ElastAlert log assertions continue to pass.

---

## Sources

- Owner decisions via Zeus (`msg_9c827b6dca4a`, 2027-01-02) - Q1 through Q5 and parallel spec alignments (`feature-flags`, `public-signup-email`).
- Read-only reconnaissance report (`audit-log-recon-report.md`, base `origin/develop` `926c363`) - existing `LoginAudit`, `RequestContext`, `EventEmitterPublisher`, `CleanableRepository`, `createPaginationQueryDto`, `logger.config.ts`, and `elastalert/rules/`.
