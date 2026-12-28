# Multi-Device Sessions & Complete Device Logout Design

> **Nota (PR #190):** caminhos e nomes atualizados. A `JwtStrategy`, os guards e a porta `BlacklistRepository` saíram de `src/core/auth`, e o `AuthFeatureModule` virou o único `AuthModule`, em `src/auth/auth.module.ts`, sem `@Global()` (`AD-006`).

**Spec**: `.specs/features/auth-multi-device-sessions/spec.md`
**Status**: Approved
**Approved Date**: 2026-12-26
**Aligned with**: `origin/feat/ai` (pós-Onda 1 — PRs #172–#176)

---

## Architecture Overview

Para suportar grandes escalas sem misturar o caminho quente (escritas frequentes de `auth.refresh_tokens` a cada rotação) com o estado estável de dispositivos conectados (`auth.sessions`), a arquitetura adota duas entidades/tabelas distintas sob a camada de Domínio (`SessionRepository` e `RefreshTokenRepository`), além da `BlacklistRepository`.

- **`auth.sessions`**: 1 registro por dispositivo/login, atualizado *in-place* em `lastUsedAt`, `currentJti`, `ipAddress`, `userAgent`, `expiresAt`, e encerrado via `revokedAt = NOW()`.
- **`auth.refresh_tokens`**: credenciais opacas rotativas apontando por FK `sessionId` para `auth.sessions`, mantendo o histórico de rotação leve para detecção de reuso e cleanup/particionamento independente.
- **`auth.blacklisted_tokens`**: invalidação imediata de `jti`s no caminho quente de verificação do `JwtStrategy`.

```mermaid
sequenceDiagram
    participant DevA as Dispositivo A
    participant DevB as Dispositivo B
    participant API as AuthController / UseCases
    participant Sess as Postgres (auth.sessions)
    participant RT as Postgres (auth.refresh_tokens)
    participant BL as Postgres (auth.blacklisted_tokens)

    DevA->>API: POST /v1/auth/login (deviceName?, IP, UA)
    API->>Sess: findActiveByUserId (verifica AUTH_MAX_ACTIVE_SESSIONS)
    opt Limite atingido (active >= max)
        API->>BL: revokeMany(oldest.currentJti)
        API->>RT: revokeBySessionIds(oldestIds)
        API->>Sess: revokeMany(oldestIds)
    end
    API->>Sess: Cria Session (id = sidA, currentJti = jtiA1)
    API->>RT: Cria RefreshToken (sessionId = sidA, jti = jtiA1)
    API-->>DevA: JWT(jtiA1, sidA) + refreshA1

    DevB->>API: POST /v1/auth/login
    API->>Sess: Cria Session (id = sidB, currentJti = jtiB1)
    API->>RT: Cria RefreshToken (sessionId = sidB, jti = jtiB1)
    API-->>DevB: JWT(jtiB1, sidB) + refreshB1

    DevA->>API: POST /v1/auth/refresh (refreshA1, IP, UA)
    API->>Sess: Verifica session.isActive (sidA)
    API->>RT: Revoga refreshA1 & cria refreshA2 (sessionId = sidA, jti = jtiA2)
    API->>Sess: updateActivity(sidA -> currentJti = jtiA2, lastUsedAt = NOW)
    API-->>DevA: JWT(jtiA2, sidA) + refreshA2

    DevA->>API: POST /v1/auth/logout (Bearer JWT(jtiA2, sidA), SEM refreshToken)
    API->>BL: revokeMany([jtiA2])
    API->>Sess: revoke(sidA)
    API->>RT: revokeBySessionId(sidA)
    API-->>DevA: 204 No Content (cookies limpos)
    Note over DevA,DevB: Dispositivo A bloqueado (JWT e Refresh retornam 401).<br/>Dispositivo B (sidB) permanece ativo.
```

```mermaid
graph TD
    C[AuthController V1] --> LU[LoginUseCase]
    C --> RU[RefreshTokenUseCase]
    C --> LOU[LogoutUseCase]
    C --> GSU[GetSessionsUseCase]
    C --> RSU[RevokeSessionUseCase]
    C --> LAU[LogoutAllUseCase]

    LU --> IH[issueAuthTokens Helper]
    RU --> IH
    IH --> RTR[RefreshTokenRepository]

    LU --> SR[SessionRepository]
    LU --> BLR[BlacklistRepository]
    RU --> SR
    RU --> BLR
    LOU --> SR
    LOU --> BLR
    LOU --> RTR
    GSU --> SR
    RSU --> SR
    RSU --> BLR
    RSU --> RTR
    LAU --> SR
    LAU --> BLR
    LAU --> RTR

    SR --> PG1[(Postgres auth.sessions)]
    RTR --> PG2[(Postgres auth.refresh_tokens)]
    BLR --> PG3[(Postgres auth.blacklisted_tokens)]
    SR -.CleanableRepository.-> ACS[AuthCleanupService]
    RTR -.CleanableRepository.-> ACS
    BLR -.CleanableRepository.-> ACS
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --- | --- | --- |
| `envSchema` | `src/core/config/env.schema.ts` | Adicionar `AUTH_MAX_ACTIVE_SESSIONS` com validação Zod (`int >= 1`, default `5`) |
| `issueAuthTokens` | `src/auth/application/helpers/issue-auth-tokens.helper.ts` | Já possui `setByPath` e `persistToken` (PRs #172/#176). Estender para receber `sessionId` explícito, assinar JWT (`sid: sessionId`) e gravar `RefreshToken` ligado via `sessionId` |
| `opaque-token.helper` | `src/core/utils/opaque-token.helper.ts` | Continuar usando `generateOpaqueToken()` e `hashOpaqueToken()` (SHA-256) |
| `PrismaRefreshTokenRepository` | `src/auth/infrastructure/persistence/prisma/prisma-refresh-token.repository.ts` | Já possui `rotate(oldTokenId, newToken)` atômico (PR #176). Estender com `sessionId`, `revokeByJti`, `revokeBySessionId`, `revokeBySessionIds`, `revokeAllForUser(..., exceptSessionId?)` |
| `PrismaBlacklistRepository` | `src/auth/infrastructure/persistence/prisma/prisma-blacklist.repository.ts` | `revoke` (`upsert`) e `isRevoked` (`findUnique`) já prontos (PR #176); falta adicionar `revokeMany(entries)` em lote |
| `CleanableRepository` & `AuthCleanupService` | `src/auth/application/services/auth-cleanup.service.ts` | Registrar o novo `PrismaSessionRepository` no multi-provider `CLEANABLE_TOKEN_REPOSITORIES` (`AD-002`) |
| `JwtStrategy` & `UserSession` | `src/auth/infrastructure/strategies/jwt.strategy.ts` | Propagar `sid` para `UserSession` e `RequestContext.user` |
| `Public` & `CurrentUser` | `src/core/auth/decorators/` | Reutilizar `@CurrentUser()` nas rotas autenticadas e `@Public()` em `logout` |
| `DomainError` | `src/core/errors/domain.error.ts` | Reutilizar `UnauthorizedError`, `ForbiddenError` e `EntityNotFoundError` |
| `UseZodSchema` | `src/core/decorators/zod.decorator.ts` | Validar `LoginDto.deviceName` e `LogoutAllDto.exceptCurrent` |

### Integration Points

| System | Integration Method |
| --- | --- |
| Prisma (`auth.prisma`) | Criação do model `Session` (`auth.sessions`, sem `activeOrganizationId?` — reservado para multi-tenant futuro) + FK opcional `sessionId` em `RefreshToken` (`auth.refresh_tokens`) + migration backward-compatible |
| NestJS Auth Guard (`JwtAuthGuard`) | Rotas `/sessions`, `/sessions/:sessionId` e `/logout-all` protegidas por padrão; `POST /logout` usa `@Public()` aceitando só JWT ou só `refreshToken` (e retorna `401` se nenhuma credencial válida for fornecida) |
| `AuthFeatureModule` (`@Global()`) | Já é `@Global()`, não possui `JwtModule.registerAsync` duplicado e já exporta `BLACKLIST_REPOSITORY` via `useExisting: PrismaBlacklistRepository` (`AD-004`; substituído pelo `AD-006`, PR #190) |
| ConfigService (`envSchema`) | `LoginUseCase` lê `AUTH_MAX_ACTIVE_SESSIONS` (fallback `5`) via `ConfigService` |

---

## Components

### 1. Config (`env.schema.ts`)
- **Purpose**: Definir e validar a variável `AUTH_MAX_ACTIVE_SESSIONS` na inicialização da aplicação.
- **Location**: `src/core/config/env.schema.ts`
- **Interfaces**: `AUTH_MAX_ACTIVE_SESSIONS: z.coerce.number().int().min(1).default(5)`
- **Dependencies**: `zod`.
- **Reuses**: Padrão existente de `envSchema`.

### 2. Core Auth (`UserSession` & `JwtStrategy`)
- **Purpose**: Propagar o identificador da sessão/dispositivo (`sid`) do JWT verificado para `UserSession`.
- **Location**: `src/core/auth/interfaces/user-session.interface.ts`, `src/auth/infrastructure/strategies/jwt.strategy.ts`
- **Interfaces**:
  - `UserSession`: adiciona `sid?: string`.
  - `JwtStrategy.validate(payload)`: extrai `sid: typeof payload.sid === 'string' ? payload.sid : undefined`.
- **Dependencies**: `ConfigService`, `BLACKLIST_REPOSITORY`, `RequestContext`.
- **Reuses**: Implementação existente da `JwtStrategy`.

### 3. `Session` Entity & `SessionRepository`
- **Purpose**: Representar dispositivos conectados de forma estável no domínio e persistência Prisma (com limpeza automática de expiradas). Não inclui `activeOrganizationId?` (fica para migration futura de multi-tenant).
- **Location**: `src/auth/domain/entities/session.entity.ts`, `src/auth/domain/repositories/session.repository.ts`, `src/auth/infrastructure/persistence/prisma/prisma-session.repository.ts`
- **Interfaces**:
  - `create(input: CreateSessionInput): Promise<Session>`
  - `findById(sessionId: string): Promise<Session | null>`
  - `findActiveByUserId(userId: string): Promise<Session[]>` (ordenado por `lastUsedAt desc`, `revokedAt: null`, `expiresAt > now()`)
  - `updateActivity(sessionId: string, input: UpdateSessionActivityInput): Promise<void>`
  - `revoke(sessionId: string): Promise<void>`
  - `revokeByCurrentJti(jti: string): Promise<void>`
  - `revokeMany(sessionIds: string[]): Promise<void>`
  - `revokeAllForUser(userId: string, exceptSessionId?: string): Promise<void>`
  - `cleanupExpired(): Promise<number>` (`CleanableRepository`)
- **Dependencies**: `PrismaService`, `Entity`, `UniqueEntityId`.
- **Reuses**: `Entity`, `CleanableRepository`.

### 4. `RefreshToken` Entity & `RefreshTokenRepository`
- **Purpose**: Armazenar tokens rotativos opacos vinculados à sessão (`sessionId`) e oferecer revogação por token, `jti`, `sessionId`(s) ou usuário.
- **Location**: `src/auth/domain/entities/refresh-token.entity.ts`, `src/auth/domain/repositories/refresh-token.repository.ts`, `src/auth/infrastructure/persistence/prisma/prisma-refresh-token.repository.ts`
- **Interfaces**:
  - `create(input: CreateRefreshTokenInput): Promise<void>` (`{ tokenHash, userId, sessionId, jti, expiresAt }`)
  - `findByToken(tokenHash: string): Promise<RefreshToken | null>`
  - `rotate(oldTokenId: string, newToken: RefreshTokenRotationInput): Promise<boolean>` *(atômico já pronto no PR #176; adicionar `sessionId` em `RefreshTokenRotationInput` e no `create` interno)*
  - `revoke(tokenId: string): Promise<void>`
  - `revokeByJti(jti: string): Promise<void>`
  - `revokeBySessionId(sessionId: string): Promise<void>`
  - `revokeBySessionIds(sessionIds: string[]): Promise<void>`
  - `revokeAllForUser(userId: string, exceptSessionId?: string): Promise<void>`
- **Dependencies**: `PrismaService`, `UniqueEntityId`.
- **Reuses**: `Entity`, `CleanableRepository`.

### 5. `BlacklistRepository` & `PrismaBlacklistRepository`
- **Purpose**: Permitir revogação idempotente unitária e em lote de `jti`s (para reuso global, expulsão por limite de dispositivos, `logout` e `logout-all`).
- **Location**: `src/core/auth/interfaces/blacklist.repository.ts` *(porta e token `BLACKLIST_REPOSITORY`, movidos no PR #175 / `AD-004`; substituído pelo `AD-006`, PR #190: hoje em `src/auth/domain/repositories/`)*, `src/auth/infrastructure/persistence/prisma/prisma-blacklist.repository.ts`
- **Interfaces**:
  - `isRevoked(jti: string): Promise<boolean>` *(pronto — `findUnique`)*
  - `revoke(jti: string, expiresAt: Date): Promise<void>` *(pronto — `upsert` idempotente, PR #176)*
  - `revokeMany(entries: Array<{ jti: string; expiresAt: Date }>): Promise<void>` *(a implementar — `createMany({ data, skipDuplicates: true })`)*
- **Dependencies**: `PrismaService`.
- **Reuses**: `CleanableRepository`.

### 6. `issueAuthTokens` Helper & `LoginUseCase`
- **Purpose**: Aplicar limite `AUTH_MAX_ACTIVE_SESSIONS` (expulsão LRU + blacklist imediata), criar registro em `auth.sessions` e emitir JWT (`jti` + `sid`) + `RefreshToken`.
- **Location**: `src/auth/application/helpers/issue-auth-tokens.helper.ts`, `src/auth/application/use-cases/login.use-case.ts`
- **Dependencies**: `USER_REPOSITORY`, `SESSION_REPOSITORY`, `REFRESH_TOKEN_REPOSITORY`, `BLACKLIST_REPOSITORY`, `JwtService`, `ConfigService`, `EventEmitter2`, `PinoLogger`.
- **Reuses**: `generateOpaqueToken`, `UserLoggedInEvent`.

### 7. `RefreshTokenUseCase`
- **Purpose**: Validar token e sessão ativa, rotacionar refresh token via `rotate()` atômico (PR #176) atualizando `auth.sessions` *in-place*, e diferenciar **reuso de token já revogado** (`isRevoked === true` → revogação global em todas as tabelas + blacklist imediata) de **corrida concorrente** (`rotate()` retorna `false` / `count === 0` → retorna `401` sem derrubar a sessão vencedora).
- **Location**: `src/auth/application/use-cases/refresh-token.use-case.ts`
- **Dependencies**: `REFRESH_TOKEN_REPOSITORY`, `SESSION_REPOSITORY`, `BLACKLIST_REPOSITORY`, `USER_REPOSITORY`, `JwtService`, `ConfigService`, `PinoLogger`.
- **Reuses**: `issueAuthTokens`, `hashOpaqueToken`, `UnauthorizedError`, `ForbiddenError`.

### 8. `LogoutUseCase`
- **Purpose**: Revogar completamente a sessão do dispositivo (`Session` + `RefreshToken` + blacklist `jti`) mesmo quando `accessToken` ou `refreshToken` for omitido.
- **Location**: `src/auth/application/use-cases/logout.use-case.ts`
- **Dependencies**: `BLACKLIST_REPOSITORY`, `SESSION_REPOSITORY`, `REFRESH_TOKEN_REPOSITORY`, `JwtService`, `PinoLogger`.
- **Reuses**: `hashOpaqueToken`, `UnauthorizedError`.

### 9. `GetSessionsUseCase`, `RevokeSessionUseCase`, `LogoutAllUseCase`
- **Locations**:
  - `src/auth/application/use-cases/get-sessions.use-case.ts`
  - `src/auth/application/use-cases/revoke-session.use-case.ts`
  - `src/auth/application/use-cases/logout-all.use-case.ts`
- **Dependencies**: `SESSION_REPOSITORY`, `REFRESH_TOKEN_REPOSITORY`, `BLACKLIST_REPOSITORY`, `PinoLogger`.
- **Reuses**: `EntityNotFoundError`.

### 10. `AuthController`, DTOs & `AuthModule`
- **Locations**: `src/auth/interface/controllers/auth.controller.ts`, `src/auth/interface/dto/{login,logout-all,session-response}.dto.ts`, `src/auth/auth.module.ts`
- **Endpoints V1**:
  - `POST /api/v1/auth/login` (`@Public()`, `200`)
  - `POST /api/v1/auth/refresh` (`@Public()`, `200`)
  - `POST /api/v1/auth/logout` (`@Public()`, `204`)
  - `GET /api/v1/auth/sessions` (autenticado, `200`)
  - `DELETE /api/v1/auth/sessions/:sessionId` (autenticado, `204`)
  - `POST /api/v1/auth/logout-all` (autenticado, `204`)

---

## Data Models

### Prisma (`prisma/schema/auth.prisma`)

> **Escopo de multi-tenant**: `activeOrganizationId?` **NÃO** é incluído em `Session` nesta feature — fica reservado para a migration futura de multi-tenant.

```prisma
model Session {
  id            String         @id @default(uuid())
  userId        String
  user          User           @relation(fields: [userId], references: [id], onDelete: Cascade)
  currentJti    String
  deviceName    String?
  ipAddress     String?
  userAgent     String?
  lastUsedAt    DateTime       @default(now())
  expiresAt     DateTime
  revokedAt     DateTime?
  createdAt     DateTime       @default(now())
  refreshTokens RefreshToken[]

  @@index([userId, revokedAt, expiresAt])
  @@index([currentJti])
  @@index([expiresAt])
  @@map("sessions")
  @@schema("auth")
}

model RefreshToken {
  id        String   @id @default(uuid())
  token     String   @unique
  userId    String
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  sessionId String?
  session   Session? @relation(fields: [sessionId], references: [id], onDelete: Cascade)
  jti       String
  isRevoked Boolean  @default(false)
  expiresAt DateTime
  createdAt DateTime @default(now())

  @@index([token])
  @@index([userId])
  @@index([sessionId])
  @@index([jti])
  @@map("refresh_tokens")
  @@schema("auth")
}
```

### TypeScript Interfaces

```typescript
export interface CreateSessionInput {
  id?: string;
  userId: string;
  currentJti: string;
  deviceName?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  expiresAt: Date;
}

export interface CreateRefreshTokenInput {
  tokenHash: string;
  userId: string;
  sessionId: string | null;
  jti: string;
  expiresAt: Date;
}

export interface SessionResponseDto {
  id: string;
  deviceName: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  lastUsedAt: Date;
  createdAt: Date;
  expiresAt: Date;
  isCurrent: boolean;
}
```

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| --- | --- | --- |
| `POST /logout` sem JWT válido e sem `refreshToken` existente | `LogoutUseCase` lança `UnauthorizedError` | HTTP `401 Unauthorized` |
| `POST /logout` com JWT válido + `refreshToken` de outro usuário | Ignora `refreshToken` estranho e revoga apenas a sessão do JWT autenticado | HTTP `204` sem impacto cross-user |
| `POST /refresh` com token **já revogado** (`isRevoked === true`, reuso detectado) | Blacklist de todos `currentJti`s ativos + `revokeAllForUser` em `SessionRepository` e `RefreshTokenRepository` + log `warn` + `UnauthorizedError` | HTTP `401` e encerramento imediato de todos os dispositivos |
| `POST /refresh` perdendo corrida concorrente (`rotate()` retorna `false` / `count === 0`) | Log `warn` + `UnauthorizedError` **sem** revogar a sessão vencedora nem outros dispositivos (`AD-005`) | HTTP `401 Unauthorized` apenas na requisição perdedora |
| `POST /refresh` cuja `Session` foi revogada/expirada | `RefreshTokenUseCase` lança `UnauthorizedError` | HTTP `401 Unauthorized` |
| `POST /refresh` de usuário `INACTIVE`/`PENDING` | Lança `ForbiddenError` | HTTP `403 Forbidden` |
| `DELETE /sessions/:sessionId` inexistente, já revogada ou de outro usuário | `RevokeSessionUseCase` lança `EntityNotFoundError` | HTTP `404 Not Found` |
| `deviceName` inválido ou `exceptCurrent` inválido | `UseZodSchema` rejeita na entrada | HTTP `400 Bad Request` |

---

## Risks & Concerns

| Concern | Location (`file:line`) | Impact | Mitigation |
| --- | --- | --- | --- |
| Corrida concorrente de refresh com token válido (`rotate()` atômico) | `src/auth/application/use-cases/refresh-token.use-case.ts` | Duas requisições simultâneas disputam o mesmo token; a perdedora (`count === 0`) retorna `401` sem derrubar a sessão vencedora (`AD-005`) | Já mitigado pelo `rotate()` atômico (PR #176); manter distinção explícita entre `isRevoked === true` e `rotate() === false`. Clientes podem ainda usar *single-flight lock* |
| `PrismaBlacklistRepository.revoke` (idempotência) | `src/auth/infrastructure/persistence/prisma/prisma-blacklist.repository.ts:19-25` | Já resolvido no PR #176 com `upsert` | Falta apenas implementar `revokeMany` com `createMany({ skipDuplicates: true })` na T5 |
| Consistência entre `auth.sessions` e `auth.refresh_tokens` durante logout/evicção | `LoginUseCase`, `LogoutUseCase`, `RevokeSessionUseCase`, `LogoutAllUseCase` | Sessão marcada revogada sem revogar tokens filhos (ou vice-versa) | Sempre revogar `Blacklist` → `RefreshToken` → `Session` no mesmo fluxo e validar `session.isActive` em `RefreshTokenUseCase` |
| `AUTH_MAX_ACTIVE_SESSIONS` reduzido em runtime com muitas sessões já ativas | `LoginUseCase` | Se limite cair de 5 para 2 e houver 4 ativas, revogar apenas 1 deixaria 3 ativas | Calcular `excess = activeSessions.length - maxActiveSessions + 1` e expulsar todas as excedentes da cauda LRU (`slice(maxActiveSessions - 1)`) |
| Limiar global de cobertura de branches (`>= 87%`) | `package.json` (`jest.coverageThreshold`) | Branches não testados podem quebrar `npm run test:cov` | Manter código limpo e cobrir 100% das ramificações em specs co-localizados |

---

## Tech Decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| Separação `auth.sessions` + `auth.refresh_tokens` (`AD-005`) | Tabela `auth.sessions` (estado estável do dispositivo, sem `activeOrganizationId?`) + FK `sessionId` em `auth.refresh_tokens` (tokens rotativos de alto volume), ambas atrás de interfaces de Domínio | Escalabilidade: desacopla crescimento/particionamento/cleanup de refresh tokens do estado duradouro das sessões, permitindo futura migração seletiva de hot path para Redis (`AD-001`) |
| Limite rígido `AUTH_MAX_ACTIVE_SESSIONS` | Default `5`, política de expulsão LRU (`lastUsedAt` mais antigo) + blacklist imediata dos JWTs expulsos | Evita locks frustrantes ao usuário e limita sessões simultâneas sem deixar sessões antigas ativas |
| Política de reuso vs. corrida concorrente (`AD-005`) | Token **já revogado** (`isRevoked === true`): revogar todas as sessões + refresh tokens + blacklist de todos `currentJti`s ativos. **Corrida concorrente** (`rotate()` retorna `false` / `count === 0`): apenas `401` sem derrubar a sessão vencedora | Prioridade máxima de segurança Zero-Trust diante de comprometimento de credencial sem falso positivo em chamadas concorrentes legítimas |
| Logout tolerante à omissão de qualquer token | `POST /auth/logout` `@Public()` validando JWT opcional e/ou `refreshToken` no `LogoutUseCase` | Garante revogação completa do dispositivo atual mesmo com `accessToken` expirado/omitido ou sem `refreshToken` |
