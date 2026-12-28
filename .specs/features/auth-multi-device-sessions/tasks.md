# Multi-Device Sessions & Complete Device Logout Tasks

> **Nota (PR #190):** caminhos e nomes atualizados. A `JwtStrategy`, os guards e a porta `BlacklistRepository` saíram de `src/core/auth`, e o `AuthFeatureModule` virou o único `AuthModule`, em `src/auth/auth.module.ts`, sem `@Global()` (`AD-006`).

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, adequacy review, Verifier, discrimination sensor).

**If the skill cannot be activated, STOP and tell the user — do not proceed without it.**

---

**Design**: `.specs/features/auth-multi-device-sessions/design.md`
**Status**: Approved
**Approved Date**: 2026-12-26
**Aligned with**: `origin/feat/ai` (pós-Onda 1 — PRs #172–#176)

---

## Divisão em 5 PRs Pequenos (Ordem de Execução)

> Todos os PRs seguem a ordem abaixo contra `feat/ai`:

1. **PR 1 — Schema, Config e Core Auth (`T1`–`T3`)** — 2,5 a 3h
2. **PR 2 — Domínio e Repositórios Prisma (`T4`–`T7`)** — 4 a 4,5h
3. **PR 3 — Login e Refresh com Sessão (`T8`–`T9`)** — 3,5 a 4h
4. **PR 4 — Logout Completo e Gestão de Sessões (`T10`–`T13`)** — 3 a 3,5h
5. **PR 5 — DTOs, Wiring, Controller e E2E (`T14`–`T15`)** — 3 a 4h

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec — confirm before Execute. Guidelines found: `.agents/AGENTS.md`, `.agents/rules/testing-standards.md`, `.agents/rules/pre-commit-checks.md`, `package.json` (`jest.coverageThreshold`: `87%` global branches).

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| --- | --- | --- | --- | --- |
| Schema / Prisma Migration | none | Prisma client generation + TypeScript build gate only | `prisma/schema/*.prisma` | `make prisma-gen && npm run build` |
| Config (`env.schema.ts`) | unit | Valid/default/min bounds (`AUTH_MAX_ACTIVE_SESSIONS`) | `src/core/config/*.spec.ts` | `npm run test` |
| Core Auth (`UserSession`, `JwtStrategy`) | unit | All branches; 1:1 to spec ACs (`sid` extraction) | `src/core/auth/**/*.spec.ts`, `src/auth/infrastructure/strategies/*.spec.ts` | `npm run test` |
| Domain Entity & Repository Contracts | unit | Entity getters/props & `isActive`; pure interfaces build-checked | `src/auth/domain/**/*.spec.ts` | `npm run test` |
| Persistence Repositories (`Prisma*Repository`) | unit | All query paths, filters, bulk ops, `CleanableRepository` & edge cases | `src/auth/infrastructure/**/*.spec.ts` | `npm run test` |
| Application (Helper & Use Cases) | unit | All branches; 1:1 to spec ACs + every listed edge case | `src/auth/application/**/*.spec.ts` | `npm run test` |
| Interface (DTOs, Controller, Module) & Flows | e2e | Co-located unit tests (DTO/Controller) + E2E happy, edge & error paths on real Postgres/Redis | `src/auth/interface/**/*.spec.ts` + `test/auth.e2e-spec.ts` | `npm run lint && npm run build && npm run test:cov && npm run test:e2e` |

## Gate Check Commands

> Generated from codebase — confirm before Execute.

| Gate Level | When to Use | Command |
| --- | --- | --- |
| Quick | After tasks with unit tests only | `npm run test` |
| Build | After schema/migration-only tasks | `make prisma-gen && npm run lint && npm run build` |
| Full | After tasks with E2E tests or controller/route changes | `npm run lint && npm run build && npm run test:cov && npm run test:e2e` |

---

## Execution Plan

Phases are ordered and run sequentially — each phase completes before the next begins, and tasks within a phase execute in order.

### Phase 1: Schema, Config & Core Auth

```
T1 ──→ T3
T1 ──→ T4
T2
```

### Phase 2: Persistence Implementations

```
T4 ──→ T5
T4 ──→ T6
T4 ──→ T7
```

### Phase 3: Application Use Cases

```
T2, T5, T6, T7 ──→ T8 ──→ T9
T5, T6, T7 ──→ T9
T5, T6, T7 ──→ T10
T6 ──→ T11
T5, T6, T7 ──→ T12
T5, T6, T7 ──→ T13
```

### Phase 4: Interface, Module Wiring & E2E

```
T8, T9, T10, T11, T12, T13 ──→ T14 ──→ T15
T3 ──→ T15
```

---

## Task Breakdown

### T1: Add `Session` Model & `sessionId` FK on `RefreshToken` in Prisma Schema

**What**: Add `Session` model (`auth.sessions`) and nullable `sessionId` FK + indexes to `RefreshToken` (`auth.refresh_tokens`) in Prisma schema and generate migration. **Explicitly out of scope**: `activeOrganizationId?` NÃO entra nesta feature (fica para a migration futura de multi-tenant).
**Where**: `prisma/schema/auth.prisma`
**Depends on**: None
**Reuses**: `prisma/schema/auth.prisma` (`User`, `RefreshToken`)
**Requirement**: AUTH-MD-01, AUTH-MD-05

**Tools**:
- MCP: `filesystem`
- Skill: `tlc-spec-driven`, `history-harness`

**Done when**:
- [ ] `Session` model created with `userId`, `currentJti`, `deviceName`, `ipAddress`, `userAgent`, `lastUsedAt`, `expiresAt`, `revokedAt`, `createdAt`, `refreshTokens` and indexes (sem `activeOrganizationId?` — reservado para multi-tenant futuro)
- [ ] `RefreshToken` updated with `sessionId` FK (`onDelete: Cascade`) and `@@index([sessionId])`, `@@index([jti])`
- [ ] Prisma migration generated and applied cleanly; Prisma Client regenerated
- [ ] Gate check passes: `make prisma-gen && npm run lint && npm run build`

**Tests**: none
**Gate**: build
**Commit**: `feat(prisma): add auth.sessions table and link refresh_tokens via sessionId`

---

### T2: Add `AUTH_MAX_ACTIVE_SESSIONS` to `envSchema`

**What**: Add `AUTH_MAX_ACTIVE_SESSIONS` (`z.coerce.number().int().min(1).default(5)`) to `envSchema` and cover it in `env.schema.spec.ts`.
**Where**: `src/core/config/env.schema.ts`, `src/core/config/env.schema.spec.ts`
**Depends on**: None
**Reuses**: `envSchema`
**Requirement**: AUTH-MD-05

**Tools**:
- MCP: `filesystem`
- Skill: `tlc-spec-driven`, `history-harness`

**Done when**:
- [ ] `AUTH_MAX_ACTIVE_SESSIONS` defaults to `5`, coerces numeric strings, and rejects `< 1` or non-integers
- [ ] Unit tests in `env.schema.spec.ts` cover default, valid coercion, and invalid bounds (`0`, `-1`)
- [ ] Gate check passes: `npm run test`

**Tests**: unit
**Gate**: quick
**Commit**: `feat(config): add AUTH_MAX_ACTIVE_SESSIONS validation to envSchema`

---

### T3: Propagate `sid` Claim in `UserSession` and `JwtStrategy`

**What**: Add optional `sid` (`session.id`) property to `UserSession` and extract `payload.sid` in `JwtStrategy.validate`.
**Where**: `src/core/auth/interfaces/user-session.interface.ts`, `src/auth/infrastructure/strategies/jwt.strategy.ts` (modify)
**Depends on**: T1
**Reuses**: `UserSession`, `JwtStrategy`
**Requirement**: AUTH-MD-01, AUTH-MD-02, AUTH-MD-04

**Tools**:
- MCP: `filesystem`
- Skill: `tlc-spec-driven`, `history-harness`

**Done when**:
- [ ] `UserSession` exposes `sid?: string`
- [ ] `JwtStrategy.validate` populates `sid` on `UserSession` and `RequestContext.user` when `payload.sid` is string
- [ ] Unit tests updated in `user-session.interface.spec.ts` and `jwt.strategy.spec.ts`
- [ ] Gate check passes: `npm run test`

**Tests**: unit
**Gate**: quick
**Commit**: `feat(core-auth): propagate session id (sid) claim into UserSession and JwtStrategy`

---

### T4: Create `Session` Entity & Update Auth Domain Repository Contracts

**What**: Create `Session` entity & `SessionRepository` contract, and extend `RefreshToken` entity & `RefreshTokenRepository` / `BlacklistRepository` contracts.
**Where**: `src/auth/domain/entities/session.entity.ts`, `src/auth/domain/repositories/session.repository.ts`, `src/auth/domain/entities/refresh-token.entity.ts`, `src/auth/domain/repositories/refresh-token.repository.ts`, `src/auth/domain/repositories/blacklist.repository.ts`
**Depends on**: T1
**Reuses**: `Entity`, `RefreshToken`, `RefreshTokenRepository`, `BlacklistRepository`
**Requirement**: AUTH-MD-01, AUTH-MD-02, AUTH-MD-03, AUTH-MD-04, AUTH-MD-05

**Tools**:
- MCP: `filesystem`
- Skill: `tlc-spec-driven`, `history-harness`

**Done when**:
- [ ] `Session` entity created with `isActive` getter (`!revokedAt && expiresAt > now()`) and exported via `entities/index.ts`
- [ ] `SessionRepository` (`SESSION_REPOSITORY`) defines `create`, `findById`, `findActiveByUserId`, `updateActivity`, `revoke`, `revokeByCurrentJti`, `revokeMany`, `revokeAllForUser`
- [ ] `RefreshToken` entity exposes `sessionId?: string | null` and `RefreshTokenRepository` defines `create(CreateRefreshTokenInput)`, `revokeByJti`, `revokeBySessionId`, `revokeBySessionIds`, `revokeAllForUser(userId, exceptSessionId?)`
- [ ] `BlacklistRepository` (em `src/auth/domain/repositories/blacklist.repository.ts`, `AD-006`) defines `revokeMany(entries)`
- [ ] Unit tests in `session.entity.spec.ts` and `refresh-token.entity.spec.ts` cover all new properties and states
- [ ] Gate check passes: `npm run test`

**Tests**: unit
**Gate**: quick
**Commit**: `feat(auth): add Session domain entity/repository contract and extend auth repository interfaces`

---

### T5: Update `PrismaBlacklistRepository` (`revokeMany`)

**What**: Implement bulk `revokeMany` via `createMany({ skipDuplicates: true })`.
> **Já coberto na Onda 1 (PR #176)**: `revoke` (`upsert` idempotente) e `isRevoked` (`findUnique`) já estão prontos em `src/auth/infrastructure/persistence/prisma/prisma-blacklist.repository.ts`. Falta apenas `revokeMany`.
**Where**: `src/auth/infrastructure/persistence/prisma/prisma-blacklist.repository.ts` (modify)
**Depends on**: T4
**Reuses**: `PrismaService`, `PrismaBlacklistRepository`
**Requirement**: AUTH-MD-02, AUTH-MD-03, AUTH-MD-04, AUTH-MD-05

**Tools**:
- MCP: `filesystem`
- Skill: `tlc-spec-driven`, `history-harness`

**Done when**:
- [x] `revoke` uses idempotent `upsert` on `jti` *(Onda 1 — PR #176)*
- [x] `isRevoked` uses `findUnique` on `jti` *(Onda 1 — PR #176)*
- [ ] `revokeMany` returns early on empty array and uses `createMany({ data, skipDuplicates: true })` otherwise
- [ ] Unit tests in `prisma-blacklist.repository.spec.ts` cover empty input and batch insert
- [ ] Gate check passes: `npm run test`

**Tests**: unit
**Gate**: quick
**Commit**: `feat(auth): add revokeMany to PrismaBlacklistRepository`

---

### T6: Implement `PrismaSessionRepository` (`SessionRepository`, `CleanableRepository`)

**What**: Create Prisma implementation of `SessionRepository` and `CleanableRepository`.
**Where**: `src/auth/infrastructure/persistence/prisma/prisma-session.repository.ts` (create)
**Depends on**: T4
**Reuses**: `PrismaService`, `Session`, `CleanableRepository`
**Requirement**: AUTH-MD-01, AUTH-MD-02, AUTH-MD-03, AUTH-MD-04, AUTH-MD-05

**Tools**:
- MCP: `filesystem`
- Skill: `tlc-spec-driven`, `history-harness`

**Done when**:
- [ ] Implements all `SessionRepository` methods (`findActiveByUserId` filters `revokedAt: null` & `expiresAt > now()` ordered by `lastUsedAt desc`)
- [ ] Implements `CleanableRepository.cleanupExpired()` deleting `expiresAt < now()`
- [ ] Unit tests in `prisma-session.repository.spec.ts` cover every method, `revokeMany` empty guard, `exceptSessionId`, and `cleanupExpired`
- [ ] Gate check passes: `npm run test`

**Tests**: unit
**Gate**: quick
**Commit**: `feat(auth): implement PrismaSessionRepository with CleanableRepository support`

---

### T7: Update `PrismaRefreshTokenRepository` for `sessionId` & Session Scoped Revocations

**What**: Add `sessionId` to `RefreshTokenRotationInput`/`create`/`rotate`/`mapToDomain`, and implement `revokeByJti`, `revokeBySessionId`, `revokeBySessionIds`, and `revokeAllForUser(userId, exceptSessionId?)`.
> **Já coberto na Onda 1 (PR #176)**: `rotate(oldTokenId, newToken)` atômico (`$transaction` + `updateMany` com `isRevoked: false`) já está pronto. Falta incluir `sessionId` e os métodos de revogação por `jti`/sessão.
**Where**: `src/auth/infrastructure/persistence/prisma/prisma-refresh-token.repository.ts` (modify)
**Depends on**: T4
**Reuses**: `PrismaService`, `PrismaRefreshTokenRepository`
**Requirement**: AUTH-MD-01, AUTH-MD-02, AUTH-MD-03, AUTH-MD-04, AUTH-MD-05

**Tools**:
- MCP: `filesystem`
- Skill: `tlc-spec-driven`, `history-harness`

**Done when**:
- [x] `rotate(oldTokenId, newToken)` atomic transaction returning `boolean` (`count === 1`) *(Onda 1 — PR #176)*
- [ ] `sessionId` added to `RefreshTokenRotationInput`, `create`, `rotate`, and `mapToDomain`
- [ ] `revokeByJti`, `revokeBySessionId`, `revokeBySessionIds` (empty array guard), and `revokeAllForUser(..., exceptSessionId)` implemented
- [ ] Unit tests in `prisma-refresh-token.repository.spec.ts` cover all new methods and branches
- [ ] Gate check passes: `npm run test`

**Tests**: unit
**Gate**: quick
**Commit**: `feat(auth): extend PrismaRefreshTokenRepository with sessionId linkage and bulk revocations`

---

### T8: Update `issueAuthTokens` & `LoginUseCase` (Session Creation + `AUTH_MAX_ACTIVE_SESSIONS`)

**What**: Update `issueAuthTokens` to inject `sid` (`sessionId`) into JWTs and link `RefreshToken.sessionId`, and update `LoginUseCase` to enforce `AUTH_MAX_ACTIVE_SESSIONS` via LRU eviction + immediate JWT blacklist before creating the new `Session`.
> **Já coberto na Onda 1 (PRs #172/#176)**: `issueAuthTokens` já possui `setByPath` (claims aninhadas) e `persistToken`. Falta adicionar `sessionId` (`sid` + FK), criar `Session` e aplicar evicção LRU no `LoginUseCase`.
**Where**: `src/auth/application/helpers/issue-auth-tokens.helper.ts`, `src/auth/application/use-cases/login.use-case.ts` (modify)
**Depends on**: T2, T5, T6, T7
**Reuses**: `issueAuthTokens`, `LoginUseCase`, `SessionRepository`, `BlacklistRepository`
**Requirement**: AUTH-MD-01, AUTH-MD-05

**Tools**:
- MCP: `filesystem`
- Skill: `tlc-spec-driven`, `history-harness`, `mermaid-flow`

**Done when**:
- [ ] `LoginUseCase` reads `AUTH_MAX_ACTIVE_SESSIONS` (default `5`), evicts oldest active sessions when `active.length >= max` (`blacklistRepository.revokeMany` + `refreshTokenRepository.revokeBySessionIds` + `sessionRepository.revokeMany`) and logs info without PII
- [ ] Creates `Session` via `sessionRepository.create(...)` and calls `issueAuthTokens` with `sessionId`
- [ ] `issueAuthTokens` sets `sid: sessionId` in JWT payload and passes `sessionId` to `refreshTokenRepository.create`
- [ ] Unit tests in `login.use-case.spec.ts` cover multi-device creation, `AUTH_MAX_ACTIVE_SESSIONS` boundary, multi-eviction when limit lowered, and existing failure cases
- [ ] Gate check passes: `npm run test`

**Tests**: unit
**Gate**: quick
**Commit**: `feat(auth): create device Session on login and enforce AUTH_MAX_ACTIVE_SESSIONS LRU eviction`

---

### T9: Update `RefreshTokenUseCase` for Session Continuity & Global Reuse Revocation

**What**: Validate linked `Session` is active, update session activity *in-place* during token rotation, and explicitly distinguish **already-revoked token reuse** (`isRevoked === true` → global revocation of all sessions + immediate blacklist) from **concurrent race loss** (`rotate()` returns `false` / `count === 0` → `401` without killing the winning session, `AD-005`).
> **Já coberto na Onda 1 (PR #176)**: `RefreshTokenUseCase` já usa `persistToken` + `rotate()` atômico e já trata perda de corrida retornando `401` sem revogar todos os tokens. Falta validar/atualizar `Session` *in-place* e expandir o ramo `isRevoked === true` para blacklist + revogação global de `Session`s.
**Where**: `src/auth/application/use-cases/refresh-token.use-case.ts` (modify)
**Depends on**: T5, T6, T7, T8
**Reuses**: `issueAuthTokens`, `SessionRepository`, `BlacklistRepository`, `RefreshTokenRepository`
**Requirement**: AUTH-MD-01, AUTH-MD-03

**Tools**:
- MCP: `filesystem`
- Skill: `tlc-spec-driven`, `history-harness`, `mermaid-flow`

**Done when**:
- [x] Uses `persistToken` + atomic `rotate()` returning `401` on concurrent loss without revoking other tokens *(Onda 1 — PR #176)*
- [ ] Validates `session = sessionRepository.findById(storedToken.sessionId)` is active (throws `UnauthorizedError` if revoked/expired; creates session if legacy token has `sessionId: null`)
- [ ] Updates `Session` *in-place* via `updateActivity` with new `currentJti`, `ipAddress`, `userAgent`, `expiresAt`, `lastUsedAt`
- [ ] On `storedToken.isRevoked === true`: blacklists all active `session.currentJti`s + `storedToken.jti` via `revokeMany`, revokes all `RefreshToken`s and `Session`s for `userId`, logs warning without PII, throws `UnauthorizedError`
- [ ] On concurrent `rotate()` loss (`count === 0`): logs warning and throws `UnauthorizedError` (`401`) **without** revoking the winning session or other active devices (`AD-005`)
- [ ] Unit tests in `refresh-token.use-case.spec.ts` cover every path and edge case (including reuse vs. concurrent race)
- [ ] Gate check passes: `npm run test`

**Tests**: unit
**Gate**: quick
**Commit**: `feat(auth): track session activity on refresh and blacklist all active sessions on token reuse`

---

### T10: Update `LogoutUseCase` for Complete Device Logout

**What**: Revoke both `Session`, `RefreshToken`s, and `accessToken` (`jti` blacklist) for the current device even when either `accessToken` or `refreshToken` is omitted, validating credentials and cross-user ownership.
**Where**: `src/auth/application/use-cases/logout.use-case.ts` (modify)
**Depends on**: T5, T6, T7
**Reuses**: `JwtService`, `BlacklistRepository`, `SessionRepository`, `RefreshTokenRepository`, `hashOpaqueToken`
**Requirement**: AUTH-MD-02

**Tools**:
- MCP: `filesystem`
- Skill: `tlc-spec-driven`, `history-harness`, `mermaid-flow`

**Done when**:
- [ ] `accessToken`-only logout blacklists `jti`, revokes `Session` (`sid` or `revokeByCurrentJti(jti)`), and revokes its `RefreshToken`s (`revokeBySessionId` or `revokeByJti`)
- [ ] `refreshToken`-only (or expired JWT + valid `refreshToken`) revokes `Session`, revokes its `RefreshToken`s, and blacklists `storedToken.jti` (+ `session.currentJti` if different)
- [ ] Rejects with `UnauthorizedError` when neither valid non-blacklisted JWT nor existing `RefreshToken` is supplied
- [ ] Ignores cross-user `refreshToken` when `storedToken.userId !== jwtClaims.sub`
- [ ] Unit tests in `logout.use-case.spec.ts` cover all combinations and edge cases
- [ ] Gate check passes: `npm run test`

**Tests**: unit
**Gate**: quick
**Commit**: `fix(auth): revoke complete device session in LogoutUseCase even when either token is omitted`

---

### T11: Create `GetSessionsUseCase`

**What**: Implement Use Case returning all active device sessions for the authenticated user ordered by `lastUsedAt desc` with `isCurrent` indicator.
**Where**: `src/auth/application/use-cases/get-sessions.use-case.ts` (create)
**Depends on**: T6
**Reuses**: `SessionRepository` (`findActiveByUserId`)
**Requirement**: AUTH-MD-04

**Tools**:
- MCP: `filesystem`
- Skill: `tlc-spec-driven`, `history-harness`, `mermaid-flow`

**Done when**:
- [ ] Maps active `Session` entities to `{ id, deviceName, ipAddress, userAgent, lastUsedAt, createdAt, expiresAt, isCurrent }`
- [ ] Unit tests in `get-sessions.use-case.spec.ts` cover multiple devices, `isCurrent` flags, and empty list
- [ ] Gate check passes: `npm run test`

**Tests**: unit
**Gate**: quick
**Commit**: `feat(auth): implement GetSessionsUseCase for listing active user devices`

---

### T12: Create `RevokeSessionUseCase`

**What**: Implement Use Case to remotely terminate a specific active device session by `sessionId` after validating ownership.
**Where**: `src/auth/application/use-cases/revoke-session.use-case.ts` (create)
**Depends on**: T5, T6, T7
**Reuses**: `SessionRepository`, `RefreshTokenRepository`, `BlacklistRepository`, `EntityNotFoundError`
**Requirement**: AUTH-MD-04

**Tools**:
- MCP: `filesystem`
- Skill: `tlc-spec-driven`, `history-harness`, `mermaid-flow`

**Done when**:
- [ ] Throws `EntityNotFoundError` (`404`) when session is not found, not active, or belongs to another user (`session.userId !== userId`)
- [ ] Blacklists `session.currentJti` (15m TTL), revokes session's `RefreshToken`s (`revokeBySessionId`), and revokes `Session`
- [ ] Unit tests in `revoke-session.use-case.spec.ts` cover success, missing/revoked session, and cross-user rejection
- [ ] Gate check passes: `npm run test`

**Tests**: unit
**Gate**: quick
**Commit**: `feat(auth): implement RevokeSessionUseCase for remote device revocation`

---

### T13: Create `LogoutAllUseCase`

**What**: Implement Use Case to revoke all active user sessions (or all except `currentSid` when `exceptCurrent` is `true`) and blacklist all target active `currentJti`s.
**Where**: `src/auth/application/use-cases/logout-all.use-case.ts` (create)
**Depends on**: T5, T6, T7
**Reuses**: `SessionRepository`, `RefreshTokenRepository`, `BlacklistRepository`
**Requirement**: AUTH-MD-04

**Tools**:
- MCP: `filesystem`
- Skill: `tlc-spec-driven`, `history-harness`, `mermaid-flow`

**Done when**:
- [ ] When `exceptCurrent` is `false`, blacklists all active `currentJti`s + `currentJti` (`currentExp`) via `revokeMany`, and revokes all `RefreshToken`s and `Session`s for `userId`
- [ ] When `exceptCurrent` is `true`, excludes `currentSid` from blacklist, `refreshTokenRepository.revokeAllForUser(userId, currentSid)`, and `sessionRepository.revokeAllForUser(userId, currentSid)`
- [ ] Unit tests in `logout-all.use-case.spec.ts` cover both modes and fallback TTL
- [ ] Gate check passes: `npm run test`

**Tests**: unit
**Gate**: quick
**Commit**: `feat(auth): implement LogoutAllUseCase supporting exceptCurrent option`

---

### T14: Update Auth DTOs & Wire New Repositories/Use Cases in `AuthModule`

**What**: Add `deviceName` to `LoginDto`, create `LogoutAllDto` and `SessionResponseDto`, register `PrismaSessionRepository` (`SESSION_REPOSITORY` + `CLEANABLE_TOKEN_REPOSITORIES`), and register the 3 new Use Cases in `AuthModule`.
> **Já coberto na Onda 1 (PR #175 / `AD-004`)**: `AuthFeatureModule` já é `@Global()`, não possui `JwtModule.registerAsync` duplicado e já exporta `BLACKLIST_REPOSITORY` via `useExisting: PrismaBlacklistRepository`. *(Estrutura substituída pelo `AD-006`, PR #190.)*
**Where**: `src/auth/interface/dto/login.dto.ts`, `src/auth/interface/dto/logout-all.dto.ts`, `src/auth/interface/dto/session-response.dto.ts`, `src/auth/auth.module.ts`
**Depends on**: T8, T9, T10, T11, T12, T13
**Reuses**: `UseZodSchema`, `CLEANABLE_TOKEN_REPOSITORIES`, `AuthModule`
**Requirement**: AUTH-MD-01, AUTH-MD-04

**Tools**:
- MCP: `filesystem`
- Skill: `tlc-spec-driven`, `history-harness`

**Done when**:
- [x] `AuthFeatureModule` is `@Global()`, without duplicate `JwtModule.registerAsync`, exporting `BLACKLIST_REPOSITORY` via `useExisting: PrismaBlacklistRepository` *(Onda 1 — PR #175 / `AD-004`; substituído pelo `AD-006`, PR #190)*
- [ ] `LoginDto` validates optional `deviceName` (`trim`, `1..100`) and `LogoutAllDto` validates optional `exceptCurrent` (`boolean`, default `false`)
- [ ] `PrismaSessionRepository` bound to `SESSION_REPOSITORY` and included in `CLEANABLE_TOKEN_REPOSITORIES`
- [ ] `GetSessionsUseCase`, `RevokeSessionUseCase`, and `LogoutAllUseCase` registered in `AuthModule`
- [ ] Unit tests updated/created in `login.dto.spec.ts` and `logout-all.dto.spec.ts`
- [ ] Gate check passes: `npm run test`

**Tests**: unit
**Gate**: quick
**Commit**: `feat(auth): add multi-device auth DTOs and wire SessionRepository & session use cases`

---

### T15: Update `AuthController` Endpoints & Add Multi-Device E2E Suite

**What**: Update `login`, `refresh`, `@Public() logout`, and expose V1 endpoints `GET /sessions`, `DELETE /sessions/:sessionId`, `POST /logout-all` in `AuthController` with co-located unit tests and full E2E tests.
> **Já coberto na Onda 1 (PR #173)**: `test/utils/e2e-helper.ts` já registra `cookieParser()`, `auth.controller.ts` já possui `resolveRefreshToken()` e `RefreshTokenSchema` já suporta cookie-only (`.optional().default({})`). Faltam as rotas novas e os E2E da feature.
**Where**: `src/auth/interface/controllers/auth.controller.ts`, `src/auth/interface/controllers/auth.controller.spec.ts`, `test/auth.e2e-spec.ts`
**Depends on**: T3, T14
**Reuses**: `AuthController`, `CurrentUser`, `Public`, `E2EHelper`
**Requirement**: AUTH-MD-01, AUTH-MD-02, AUTH-MD-03, AUTH-MD-04, AUTH-MD-05

**Tools**:
- MCP: `filesystem`
- Skill: `tlc-spec-driven`, `history-harness`

**Done when**:
- [x] `test/utils/e2e-helper.ts` registers `cookieParser()`, `auth.controller.ts` has `resolveRefreshToken()`, and `RefreshTokenSchema` is cookie-only *(Onda 1 — PR #173)*
- [ ] `POST /v1/auth/login` extracts `deviceName` (`dto.deviceName` or `x-device-name`), `ip`, `user-agent`
- [ ] `POST /v1/auth/refresh` passes `ip` and `user-agent` to `RefreshTokenUseCase`
- [ ] `POST /v1/auth/logout` is `@Public()`, accepts only JWT or only `refreshToken`, clears cookies on `204`, returns `401` if no valid credentials
- [ ] `GET /v1/auth/sessions`, `DELETE /v1/auth/sessions/:sessionId`, `POST /v1/auth/logout-all` implemented and clearing cookies when current session is terminated
- [ ] Unit tests in `auth.controller.spec.ts` cover all new routes, header/body fallbacks, and cookie clearing
- [ ] E2E tests in `test/auth.e2e-spec.ts` validate multi-device login/listing, `AUTH_MAX_ACTIVE_SESSIONS` eviction, logout without `refreshToken`, logout without `accessToken`, global reuse revocation vs. concurrent race `401`, remote session revocation (`204`/`404`), and `logout-all` (`exceptCurrent` true/false)
- [ ] Gate check passes: `npm run lint && npm run build && npm run test:cov && npm run test:e2e`

**Tests**: e2e
**Gate**: full
**Commit**: `feat(auth): expose multi-device session routes and complete device logout in AuthController`

---

## Phase Execution Map

Visual representation of task ordering and dependencies:

```
Phase 1 → Phase 2 → Phase 3 → Phase 4

Phase 1:
  T1 ──→ T3
  T1 ──→ T4
  T2

Phase 2:
  T4 ──→ T5
  T4 ──→ T6
  T4 ──→ T7

Phase 3:
  T2, T5, T6, T7 ──→ T8 ──→ T9
  T5, T6, T7 ──→ T9
  T5, T6, T7 ──→ T10
  T6 ──→ T11
  T5, T6, T7 ──→ T12
  T5, T6, T7 ──→ T13

Phase 4:
  T8, T9, T10, T11, T12, T13 ──→ T14 ──→ T15
  T3 ──→ T15
```

---

## Task Granularity Check

| Task | Scope | Status |
| --- | --- | --- |
| T1 | 1 schema file + migration | ✅ Granular |
| T2 | 1 env schema field + unit tests | ✅ Granular |
| T3 | `UserSession` + `JwtStrategy` (`sid` propagation + tests) | ⚠️ Cohesive pair |
| T4 | `Session` entity/repo + auth repo interface updates | ⚠️ Cohesive contracts |
| T5 | `PrismaBlacklistRepository` + tests | ✅ Granular |
| T6 | `PrismaSessionRepository` + tests | ✅ Granular |
| T7 | `PrismaRefreshTokenRepository` + tests | ✅ Granular |
| T8 | `issueAuthTokens` helper + `LoginUseCase` + tests | ⚠️ Cohesive caller+helper |
| T9 | `RefreshTokenUseCase` + tests | ✅ Granular |
| T10 | `LogoutUseCase` + tests | ✅ Granular |
| T11 | `GetSessionsUseCase` + tests | ✅ Granular |
| T12 | `RevokeSessionUseCase` + tests | ✅ Granular |
| T13 | `LogoutAllUseCase` + tests | ✅ Granular |
| T14 | Auth DTOs (`login`, `logout-all`, `session-response`) + `AuthModule` | ⚠️ Cohesive interface wiring |
| T15 | `AuthController` + unit tests + E2E tests | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (task body) | Diagram Shows | Status |
| --- | --- | --- | --- |
| T1 | None | Root node in Phase 1 | ✅ Match |
| T2 | None | Root node in Phase 1 | ✅ Match |
| T3 | T1 | `T1 ──→ T3` | ✅ Match |
| T4 | T1 | `T1 ──→ T4` | ✅ Match |
| T5 | T4 | `T4 ──→ T5` | ✅ Match |
| T6 | T4 | `T4 ──→ T6` | ✅ Match |
| T7 | T4 | `T4 ──→ T7` | ✅ Match |
| T8 | T2, T5, T6, T7 | `T2, T5, T6, T7 ──→ T8` | ✅ Match |
| T9 | T5, T6, T7, T8 | `T8 ──→ T9`, `T5, T6, T7 ──→ T9` | ✅ Match |
| T10 | T5, T6, T7 | `T5, T6, T7 ──→ T10` | ✅ Match |
| T11 | T6 | `T6 ──→ T11` | ✅ Match |
| T12 | T5, T6, T7 | `T5, T6, T7 ──→ T12` | ✅ Match |
| T13 | T5, T6, T7 | `T5, T6, T7 ──→ T13` | ✅ Match |
| T14 | T8, T9, T10, T11, T12, T13 | `T8, T9, T10, T11, T12, T13 ──→ T14` | ✅ Match |
| T15 | T3, T14 | `T14 ──→ T15`, `T3 ──→ T15` | ✅ Match |

---

## Test Co-location Validation

| Task | Code Layer Created/Modified | Matrix Requires | Task Says | Status |
| --- | --- | --- | --- | --- |
| T1: Evolve Prisma Schema | Schema / Prisma Migration | none | none | ✅ OK |
| T2: Add `AUTH_MAX_ACTIVE_SESSIONS` | Config (`env.schema.ts`) | unit | unit | ✅ OK |
| T3: Propagate `sid` in Core Auth | Core Auth (`UserSession`, `JwtStrategy`) | unit | unit | ✅ OK |
| T4: `Session` Entity & Repo Contracts | Domain Entity & Repository Contracts | unit | unit | ✅ OK |
| T5: Update `PrismaBlacklistRepository` | Persistence Repositories | unit | unit | ✅ OK |
| T6: Create `PrismaSessionRepository` | Persistence Repositories | unit | unit | ✅ OK |
| T7: Update `PrismaRefreshTokenRepository` | Persistence Repositories | unit | unit | ✅ OK |
| T8: Update `issueAuthTokens` & `LoginUseCase` | Application (Helper & Use Cases) | unit | unit | ✅ OK |
| T9: Update `RefreshTokenUseCase` | Application (Helper & Use Cases) | unit | unit | ✅ OK |
| T10: Update `LogoutUseCase` | Application (Helper & Use Cases) | unit | unit | ✅ OK |
| T11: Create `GetSessionsUseCase` | Application (Helper & Use Cases) | unit | unit | ✅ OK |
| T12: Create `RevokeSessionUseCase` | Application (Helper & Use Cases) | unit | unit | ✅ OK |
| T13: Create `LogoutAllUseCase` | Application (Helper & Use Cases) | unit | unit | ✅ OK |
| T14: DTOs & Module Wiring | Interface (DTOs, Module) | unit | unit | ✅ OK |
| T15: Controller Routes & E2E | Interface (Controller & E2E) | e2e | e2e | ✅ OK |
