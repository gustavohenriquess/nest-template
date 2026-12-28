# Auth Refresh Token and Blacklist Tasks

> **Nota (PR #190):** caminhos e nomes atualizados. A `JwtStrategy`, os guards e a porta `BlacklistRepository` saíram de `src/core/auth`, e o `AuthFeatureModule` virou o único `AuthModule`, em `src/auth/auth.module.ts`, sem `@Global()` (`AD-006`).

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, adequacy review, Verifier, discrimination sensor).

---

**Design**: `.specs/features/auth-refresh-blacklist/design.md`
**Status**: Draft

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec — confirm before Execute. Guidelines found: `package.json` Jest config (90% global coverage gate).

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| ---------- | ------------------ | -------------------- | ---------------- | ----------- |
| Domain / Repositories | unit | All branches; 1:1 to spec ACs; every listed edge case has a test | `src/**/*.spec.ts` | `npm run test` |
| Application (Services/Use Cases) | unit | All branches; 1:1 to spec ACs; every listed edge case has a test | `src/**/*.spec.ts` | `npm run test` |
| Controller/Strategy | e2e / integration | All routes in scope: happy path + every listed edge case + error/failure paths | `test/**/*.e2e-spec.ts` | `npm run test:e2e` |
| Prisma Schema | none | — (build gate only) | — | build gate only |

## Gate Check Commands

> Generated from codebase — confirm before Execute.

| Gate Level | When to Use | Command |
| ---------- | ----------- | ------- |
| Quick | After tasks with unit tests only | `npm run test` |
| Full | After tasks with e2e/integration tests | `npm run test && npm run test:e2e` |
| Build | After phase completion or config/entity-only tasks | `npm run lint && npm run build` |

---

## Execution Plan

### Phase 1: Foundation (Database & Contracts)
T1 → T2

### Phase 2: Infrastructure (Repositories)
T3 → T4 → T5

### Phase 3: Application (Services & Events)
T6 → T7

### Phase 4: Integration (Use Cases, Controllers & Strategies)
T8 → T9 → T10 → T11 → T12 → T13 → T14 → T15

## Phase Execution Map

```text
Phase 1:  T1 ──→ T2
Phase 2:  T3 ──→ T4 ──→ T5
Phase 3:  T6 ──→ T7
Phase 4:  T8 ──→ T9 ──→ T10 ──→ T11 ──→ T12 ──→ T13 ──→ T14 ──→ T15
```

---

## Task Breakdown

### T1: Update Prisma Schema
**What**: Define `RefreshToken`, `BlacklistedToken`, and `LoginAudit` models in `schema.prisma`.
**Where**: `schema.prisma` (find the correct location, likely `prisma/schema.prisma` or via glob search).
**Depends on**: None
**Reuses**: Existing User relation.
**Requirement**: AUTH-SEC-01, AUTH-SEC-02

**Tools**:
- MCP: `filesystem`
- Skill: NONE

**Done when**:
- [x] Models created matching design.md
- [x] Prisma format runs cleanly
- [x] Prisma client generates without errors
- [x] Gate check passes: `build`

**Tests**: none
**Gate**: build

---

### T2: Create Domain Interfaces
**What**: Define `IBlacklistRepository`, `IRefreshTokenRepository`, and `ILoginAuditRepository` interfaces.
**Where**: `src/auth/domain/repositories/`
**Depends on**: None
**Reuses**: N/A
**Requirement**: AUTH-SEC-01, AUTH-SEC-02

**Tools**:
- MCP: `filesystem`
- Skill: NONE

**Done when**:
- [x] Interfaces match design.md
- [x] Exported properly via barrel files if any
- [x] Gate check passes: `build`

**Tests**: unit
**Gate**: quick

---

### T3: Implement PostgresBlacklistRepository
**What**: Create Prisma implementation of Blacklist repository.
**Where**: `src/auth/infrastructure/persistence/postgres/postgres-blacklist.repository.ts`
**Depends on**: T1, T2
**Reuses**: `PrismaService`
**Requirement**: AUTH-SEC-01

**Tools**:
- MCP: `filesystem`
- Skill: NONE

**Done when**:
- [x] Implements `IBlacklistRepository`
- [x] Methods `isRevoked`, `revoke`, and `cleanupExpired` implemented
- [x] Test count: Tests pass (no silent deletions)
- [x] Gate check passes: `npm run test`

**Tests**: unit
**Gate**: quick

---

### T4: Implement PostgresRefreshTokenRepository
**What**: Create Prisma implementation of Refresh Token repository.
**Where**: `src/auth/infrastructure/persistence/postgres/postgres-refresh-token.repository.ts`
**Depends on**: T1, T2
**Reuses**: `PrismaService`
**Requirement**: AUTH-SEC-01

**Tools**:
- MCP: `filesystem`
- Skill: NONE

**Done when**:
- [x] Implements `IRefreshTokenRepository`
- [x] All methods implemented
- [x] Test count: Tests pass
- [x] Gate check passes: `npm run test`

**Tests**: unit
**Gate**: quick

---

### T5: Implement PostgresLoginAuditRepository
**What**: Create Prisma implementation of Login Audit repository.
**Where**: `src/auth/infrastructure/persistence/postgres/postgres-login-audit.repository.ts`
**Depends on**: T1, T2
**Reuses**: `PrismaService`
**Requirement**: AUTH-SEC-02

**Tools**:
- MCP: `filesystem`
- Skill: NONE

**Done when**:
- [x] Implements `ILoginAuditRepository`
- [x] `logAttempt` method implemented
- [x] Test count: Tests pass
- [x] Gate check passes: `npm run test`

**Tests**: unit
**Gate**: quick

---

### T6: Create Login Audit Event Listener
**What**: Implement Event Listener to catch `UserLoggedInEvent` and save via `ILoginAuditRepository`.
**Where**: `src/auth/application/listeners/login-audit.listener.ts`
**Depends on**: T5
**Reuses**: `@nestjs/event-emitter`
**Requirement**: AUTH-SEC-02

**Tools**:
- MCP: `filesystem`
- Skill: NONE

**Done when**:
- [x] Listener created and handles event asynchronously
- [x] Uses ILoginAuditRepository
- [x] Test count: Tests pass
- [x] Gate check passes: `npm run test`

**Tests**: unit
**Gate**: quick

---

### T7: Create AuthCleanupService (Cronjob)
**What**: Implement cleanup service that clears expired tokens.
**Where**: `src/auth/application/services/auth-cleanup.service.ts`
**Depends on**: T3, T4
**Reuses**: `@nestjs/schedule`
**Requirement**: AUTH-SEC-03

**Tools**:
- MCP: `filesystem`
- Skill: NONE

**Done when**:
- [x] `@Cron` decorator configured
- [x] Injects `@Optional()` `CLEANABLE_TOKEN_REPOSITORIES` (`CleanableRepository[]`) and runs `cleanupExpired` on all registered cleanable repositories
- [x] Test count: Tests pass
- [x] Gate check passes: `npm run test`

**Tests**: unit
**Gate**: quick

---

### T8: Create AuthCleanupController
**What**: Expose HTTP endpoint `POST /auth/cleanup`.
**Where**: `src/auth/interface/controllers/auth-cleanup.controller.ts`
**Depends on**: T7
**Reuses**: `AuthCleanupService`
**Requirement**: AUTH-SEC-03

**Tools**:
- MCP: `filesystem`
- Skill: NONE

**Done when**:
- [x] Controller defined and wired in AuthModule
- [x] Triggers cleanup service manually
- [x] Test count: Tests pass
- [x] Gate check passes: `npm run test:e2e`

**Tests**: e2e
**Gate**: full

---

### T9: Update LoginUseCase
**What**: Update Login logic to issue Refresh Tokens and emit audit events. Update JWT TTL.
**Where**: `src/auth/application/use-cases/login.use-case.ts` (or similar).
**Depends on**: T4
**Reuses**: `JwtModule`
**Requirement**: AUTH-SEC-01, AUTH-SEC-02

**Tools**:
- MCP: `filesystem`
- Skill: NONE

**Done when**:
- [x] JWT TTL is 15m
- [x] Adds `jti` (UUID) to JWT Payload
- [x] Returns both accessToken and refreshToken
- [x] Audit event is emitted
- [x] Test count: Tests pass
- [x] Gate check passes: `npm run test`

**Tests**: unit
**Gate**: quick

---

### T10: Update AuthController (Login)
**What**: Update Login Endpoint to reflect the new UseCase signature and pass client metadata.
**Where**: `src/auth/interface/controllers/auth.controller.ts`
**Depends on**: T9
**Reuses**: `LoginUseCase`
**Requirement**: AUTH-SEC-01, AUTH-SEC-02

**Tools**:
- MCP: `filesystem`
- Skill: NONE

**Done when**:
- [x] Extracts IP Address and User-Agent from Request
- [x] Endpoint returns both tokens
- [x] Test count: Tests pass
- [x] Gate check passes: `npm run test:e2e`

**Tests**: e2e
**Gate**: full

---

### T11: Update JwtStrategy for Blacklist
**What**: Intercept JWT validation to check against the Blacklist.
**Where**: `src/auth/infrastructure/strategies/jwt.strategy.ts`
**Depends on**: T3
**Reuses**: `IBlacklistRepository`
**Requirement**: AUTH-SEC-01

**Tools**:
- MCP: `filesystem`
- Skill: NONE

**Done when**:
- [x] `validate` method checks `isRevoked(payload.jti)`
- [x] Throws `UnauthorizedException` if true
- [x] Test count: Tests pass
- [x] Gate check passes: `npm run test:e2e`

**Tests**: e2e
**Gate**: full

---

### T12: Create RefreshTokenUseCase
**What**: Create Use Case to validate and rotate refresh tokens.
**Where**: `src/auth/application/use-cases/refresh-token.use-case.ts`
**Depends on**: T4, T9
**Reuses**: `IRefreshTokenRepository`
**Requirement**: AUTH-SEC-01

**Tools**:
- MCP: `filesystem`
- Skill: NONE

**Done when**:
- [x] Validates token expiry and existence
- [x] Rotates tokens and issues new ones
- [x] Test count: Tests pass
- [x] Gate check passes: `npm run test`

**Tests**: unit
**Gate**: quick

---

### T13: Create Refresh Token Route
**What**: Create Controller endpoint for `POST /auth/refresh`.
**Where**: `src/auth/interface/controllers/auth.controller.ts`
**Depends on**: T12
**Reuses**: `RefreshTokenUseCase`
**Requirement**: AUTH-SEC-01

**Tools**:
- MCP: `filesystem`
- Skill: NONE

**Done when**:
- [x] Route passes token to Use Case
- [x] Returns new pair of tokens
- [x] Test count: Tests pass
- [x] Gate check passes: `npm run test:e2e`

**Tests**: e2e
**Gate**: full

---

### T14: Create LogoutUseCase
**What**: Create Use Case to orchestrate logout (add JWT to blacklist and revoke refresh token).
**Where**: `src/auth/application/use-cases/logout.use-case.ts`
**Depends on**: T3, T4
**Reuses**: `IBlacklistRepository`, `IRefreshTokenRepository`
**Requirement**: AUTH-SEC-01

**Tools**:
- MCP: `filesystem`
- Skill: NONE

**Done when**:
- [x] Adds `jti` to Blacklist
- [x] Deletes/revokes active refresh token
- [x] Test count: Tests pass
- [x] Gate check passes: `npm run test`

**Tests**: unit
**Gate**: quick

---

### T15: Create Logout Route
**What**: Create Controller endpoint for `POST /auth/logout`.
**Where**: `src/auth/interface/controllers/auth.controller.ts`
**Depends on**: T14
**Reuses**: `LogoutUseCase`
**Requirement**: AUTH-SEC-01

**Tools**:
- MCP: `filesystem`
- Skill: NONE

**Done when**:
- [x] Exposes authenticated endpoint
- [x] Calls LogoutUseCase correctly
- [x] Test count: Tests pass
- [x] Gate check passes: `npm run test:e2e`

**Tests**: e2e
**Gate**: full

---

## Task Granularity Check

| Task | Scope | Status |
| --- | --- | --- |
| T1 | 1 file (Prisma) | ✅ Granular |
| T2 | 3 tiny interface files | ✅ Granular |
| T3 | 1 component (Blacklist Repo) | ✅ Granular |
| T4 | 1 component (Refresh Repo) | ✅ Granular |
| T5 | 1 component (Audit Repo) | ✅ Granular |
| T6 | 1 function/listener | ✅ Granular |
| T7 | 1 service | ✅ Granular |
| T8 | 1 controller | ✅ Granular |
| T9 | 1 use-case update | ✅ Granular |
| T10 | 1 controller update | ✅ Granular |
| T11 | 1 strategy update | ✅ Granular |
| T12 | 1 use-case | ✅ Granular |
| T13 | 1 endpoint | ✅ Granular |
| T14 | 1 use-case | ✅ Granular |
| T15 | 1 endpoint | ✅ Granular |

## Diagram-Definition Cross-Check

| Task | Depends On | Diagram Shows | Status |
| --- | --- | --- | --- |
| T3 | T1, T2 | T1, T2 | ✅ Match |
| T4 | T1, T2 | T1, T2 | ✅ Match |
| T5 | T1, T2 | T1, T2 | ✅ Match |
| T6 | T5 | T5 | ✅ Match |
| T7 | T3, T4 | T3, T4 | ✅ Match |
| T8 | T7 | T7 | ✅ Match |
| T9 | T4 | T4 | ✅ Match |
| T10 | T9 | T9 | ✅ Match |
| T11 | T3 | T3 | ✅ Match |
| T12 | T4, T9 | T4, T9 | ✅ Match |
| T13 | T12 | T12 | ✅ Match |
| T14 | T3, T4 | T3, T4 | ✅ Match |
| T15 | T14 | T14 | ✅ Match |

## Test Co-location Validation

| Task | Code Layer | Matrix Requires | Task Says | Status |
| --- | --- | --- | --- | --- |
| T1 | Prisma Schema | none | none | ✅ OK |
| T2 | Interfaces | none | none | ✅ OK |
| T3 | Repositories | unit | unit | ✅ OK |
| T4 | Repositories | unit | unit | ✅ OK |
| T5 | Repositories | unit | unit | ✅ OK |
| T6 | Application | unit | unit | ✅ OK |
| T7 | Application | unit | unit | ✅ OK |
| T8 | Controller | e2e | e2e | ✅ OK |
| T9 | Application (Use Case) | unit | unit | ✅ OK |
| T10 | Controller | e2e | e2e | ✅ OK |
| T11 | Strategy | e2e | e2e | ✅ OK |
| T12 | Application (Use Case) | unit | unit | ✅ OK |
| T13 | Controller | e2e | e2e | ✅ OK |
| T14 | Application (Use Case) | unit | unit | ✅ OK |
| T15 | Controller | e2e | e2e | ✅ OK |
