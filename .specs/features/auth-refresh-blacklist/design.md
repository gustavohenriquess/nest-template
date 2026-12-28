# Auth Refresh Token and Blacklist Design

> **Nota (PR #190):** caminhos e nomes atualizados. A `JwtStrategy`, os guards e a porta `BlacklistRepository` saíram de `src/core/auth`, e o `AuthFeatureModule` virou o único `AuthModule`, em `src/auth/auth.module.ts`, sem `@Global()` (`AD-006`).

**Spec**: `.specs/features/auth-refresh-blacklist/spec.md`
**Status**: Draft

---

## Architecture Overview

Para lidar com a revogação de tokens de forma performática utilizando Postgres (adotando SOLID para manter independência), introduziremos abstrações focadas na interface de repositórios na camada de Domínio/Application.
A arquitetura se apoia na emissão de eventos assíncronos (`@nestjs/event-emitter`) para o Audit de Login, garantindo que as rotas de Auth sejam puras e não tenham perda de latência (response time).

```mermaid
graph TD
    Client -->|Login| AuthController
    AuthController --> LoginUseCase
    LoginUseCase -->|Issue| RefreshTokenRepo
    LoginUseCase -->|Emit Event| EventBus[Event Emitter]
    EventBus -->|Async| LoginAuditListener
    LoginAuditListener --> LoginAuditRepo

    Client -->|Refresh Token| RefreshController
    RefreshController --> RefreshUseCase
    RefreshUseCase --> RefreshTokenRepo

    Client -->|Logout| AuthController
    AuthController --> LogoutUseCase
    LogoutUseCase --> BlacklistRepo
    LogoutUseCase --> RefreshTokenRepo

    Client -->|Protected Route| JwtStrategy
    JwtStrategy --> BlacklistRepo
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --- | --- | --- |
| `PrismaService` | `src/core/infrastructure/persistence/prisma/prisma.service.ts` | O driver oficial para injetar nas implementações dos repositórios. |
| `JwtModule` / `JwtStrategy` | `src/auth/auth.module.ts`, `src/auth/infrastructure/strategies/` | Interceptaremos a estratégia do JWT para injetar a validação contra a `IBlacklistRepository`. |

---

## Components

### IBlacklistRepository (Interface)
- **Purpose**: Contrato para checar e adicionar tokens revogados (JTI).
- **Location**: `src/auth/domain/repositories/blacklist.repository.ts`
- **Interfaces**:
  - `isRevoked(jti: string): Promise<boolean>`
  - `revoke(jti: string, expiresAt: Date): Promise<void>`

### CleanableRepository (Interface - ISP)
- **Purpose**: Contrato segregado para repositórios cujo storage não possui TTL nativo (ex.: Postgres) e exigem rotina periódica de limpeza de expirados. Repositórios com TTL nativo (ex.: Redis) não precisam implementá-la.
- **Location**: `src/auth/domain/repositories/cleanable.repository.ts`
- **Injection Token**: `CLEANABLE_TOKEN_REPOSITORIES` (multi-provider `CleanableRepository[]`)
- **Interfaces**:
  - `cleanupExpired(): Promise<number>`

### PostgresBlacklistRepository (Infrastructure)
- **Purpose**: Implementação do repositório da Blacklist usando Prisma.
- **Location**: `src/auth/infrastructure/persistence/postgres/postgres-blacklist.repository.ts`
- **Dependencies**: `PrismaService`
- **Reuses**: Implements `BlacklistRepository`, `CleanableRepository`

### IRefreshTokenRepository (Interface)
- **Purpose**: Contrato para gerenciar os Refresh Tokens (camada passiva de persistência).
- **Location**: `src/auth/domain/repositories/refresh-token.repository.ts`
- **Interfaces**:
  - `create(tokenHash: string, userId: string, jti: string, expiresAt: Date): Promise<void>` - Persiste o hash SHA-256 gerado por `generateOpaqueToken()`.
  - `findByToken(tokenHash: string): Promise<RefreshToken | null>`
  - `revoke(tokenId: string): Promise<void>`
  - `revokeAllForUser(userId: string): Promise<void>`

### PostgresRefreshTokenRepository (Infrastructure)
- **Purpose**: Implementação do Refresh Token usando Prisma.
- **Location**: `src/auth/infrastructure/persistence/postgres/postgres-refresh-token.repository.ts`
- **Dependencies**: `PrismaService`
- **Reuses**: Implements `RefreshTokenRepository`, `CleanableRepository`

### ILoginAuditRepository (Interface)
- **Purpose**: Contrato isolado para salvar os rastros da auditoria.
- **Location**: `src/auth/domain/repositories/login-audit-repository.interface.ts`
- **Interfaces**:
  - `logAttempt(data: LoginAuditData): Promise<void>`

### PostgresLoginAuditRepository (Infrastructure)
- **Purpose**: Implementação da gravação de auditoria.
- **Location**: `src/auth/infrastructure/persistence/postgres/postgres-login-audit.repository.ts`
- **Dependencies**: `PrismaService`

### AuthCleanupService (Application)
- **Purpose**: Classe core que detém o `@Cron()` e a lógica principal de chamar o cleanup nos repositórios registráveis que precisam de limpeza manual.
- **Location**: `src/auth/application/services/auth-cleanup.service.ts`
- **Interfaces**:
  - `runCleanup(): Promise<number>`
- **Dependencies**: `@Optional() @Inject(CLEANABLE_TOKEN_REPOSITORIES) cleanableRepositories: CleanableRepository[] = []`

### LogoutUseCase (Application)
- **Purpose**: Orquestra o logout adicionando o JTI na Blacklist e revogando o Refresh Token.
- **Location**: `src/auth/application/use-cases/logout.use-case.ts`
- **Dependencies**: `IBlacklistRepository`, `IRefreshTokenRepository`

### AuthCleanupController (Interface)
- **Purpose**: Exposição do endpoint HTTP `/auth/cleanup` para *Triggers* externos de infra.
- **Location**: `src/auth/interface/controllers/auth-cleanup.controller.ts`
- **Dependencies**: `AuthCleanupService`

---

## Data Models (if applicable)

Atualização a ser inserida no arquivo `schema.prisma`:

```prisma
model RefreshToken {
  id        String   @id @default(uuid())
  token     String   @unique // Token puro ou um Hash se quisermos ocultar
  userId    String
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  jti       String   // ID do JWT correspondente gerado
  isRevoked Boolean  @default(false)
  expiresAt DateTime
  createdAt DateTime @default(now())

  @@index([token])
  @@index([userId])
  @@map("refresh_tokens")
}

model BlacklistedToken {
  id        String   @id @default(uuid())
  jti       String   @unique
  expiresAt DateTime
  createdAt DateTime @default(now())

  @@index([jti])
  @@index([expiresAt]) // Essencial para varreduras de Cleanup rápidas
  @@map("blacklisted_tokens")
}

model LoginAudit {
  id        String   @id @default(uuid())
  userId    String?  // Pode ser nulo em falhas
  ipAddress String?
  userAgent String?
  status    String   // "SUCCESS", "FAILED"
  jti       String?  // Referência da sessão caso sucesso
  createdAt DateTime @default(now())

  @@index([userId])
  @@index([createdAt])
  @@map("login_audits")
}
```

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| --- | --- | --- |
| Token JWT na Blacklist | `JwtStrategy` detecta via `isRevoked(jti)` e atira `UnauthorizedException` | Resposta 401 Unauthorized imediata, exigindo novo login. |
| Falha no DB durante gravação de Auditoria | O *Event Listener* captura o erro internamente e loga via `Logger` do Nest, mas não arremessa o throw para cima. | Nenhum impacto. O usuário loga com sucesso (Princípio de Isolamento). |

---

## Risks & Concerns

| Concern | Location (file:line) | Impact | Mitigation |
| --- | --- | --- | --- |
| Gargalo de Conexões (Pool Exhaustion) | Validar Blacklist no `JwtStrategy` (toda rota protegida acionará o DB) | Secamento das conexões simultâneas da aplicação, derrubando endpoints que sequer usam banco de dados primário. | A tabela `blacklisted_tokens` foi projetada **apenas com os campos cruciais** e com índice diretamente no campo consultado (`jti`). O Lookup será `O(log N)` no disco. Se isso escalar para gargalo de TCP, a arquitetura de Inversão de Dependência permite injetar uma camada `RedisBlacklistRepository` no futuro. |
| Chamadas abusivas no Endpoint Cleanup | `AuthCleanupController` | Desperdício de recursos de computação do banco se chamado repetidamente. | Como a ação do Cronjob é **Idempotente** (excluir o que é `< NOW()`), não há risco lógico de inconsistência. Deve-se contudo colocar um Rate Limit (Throttler) na rota ou exigir um cabeçalho/API-KEY de infraestrutura. |

---

## Tech Decisions (only non-obvious ones)

| Decision | Choice | Rationale |
| --- | --- | --- |
| Deleção Cascata nativa | O `RefreshToken` e o `LoginAudit` apontam para o `User` | Manter integridade referencial via banco ao invés de apagar manualmente no momento da deleção de conta de usuário, salvando processamento. |
| Event Driven Audit local | Usar `@nestjs/event-emitter` | Uma biblioteca Pub/Sub leve em memória cumpre o papel de descolar a requisição de HTTP da gravação no banco sem precisar levantar instâncias de RabbitMQ ou Kafka prematuramente. |
