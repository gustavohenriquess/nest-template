---
id: harness.search.auth-refresh-blacklist-spec-analysis
title: Análise da Spec e Execução de Tarefas (Auth Refresh Token & Blacklist)
kind: context
category: search
status: active
owner: product-engineering
audience:
  - developers
  - ai-agents
tags:
  - auth
  - refresh-token
  - blacklist
  - login-audit
  - spec-analysis
  - tlc-spec-driven
created_at: 2026-11-16
updated_at: 2026-11-16
related:
  - path: ../../../.specs/STATE.md
    label: Estado Atual do Projeto (STATE)
    relation: references
  - path: ../../../.specs/features/auth-refresh-blacklist/spec.md
    label: Especificação da Feature
    relation: references
  - path: ../../../.specs/features/auth-refresh-blacklist/design.md
    label: Design Arquitetural da Feature
    relation: references
  - path: ../../../.specs/features/auth-refresh-blacklist/tasks.md
    label: Plano de Tarefas da Feature
    relation: references
  - path: ../tasks/2026-08-12-execution-t1.md
    label: Registro de Execução T1
    relation: references
  - path: ../tasks/2026-08-12-execution-t2.md
    label: Registro de Execução T2
    relation: references
  - path: ../tasks/2026-08-12-execution-t3.md
    label: Registro de Execução T3
    relation: references
---

<!-- ai:doc id="harness.search.auth-refresh-blacklist-spec-analysis" category="search" kind="context" status="active" -->
<!-- ai:tags auth refresh-token blacklist login-audit spec-analysis tlc-spec-driven -->
<!-- ai:audience developers ai-agents -->

# Análise da Spec e Execução de Tarefas (Auth Refresh Token & Blacklist)

<!-- ai:section id="harness.search.auth-refresh-blacklist-spec-analysis.objective" category="search" tags="objective,spec,tasks" -->

## Objetivo da Busca
Analisar a especificação em execução referenciada pelos registros em `ai/harness/tasks` e `.specs/features/auth-refresh-blacklist/`, avaliando o progresso atual, o alinhamento com a arquitetura do repositório e os riscos ou lacunas técnicas para as próximas tarefas (T4 a T15).

<!-- ai:section id="harness.search.auth-refresh-blacklist-spec-analysis.files" category="search" tags="files,inspected" -->

## Arquivos Analisados
- `ai/harness/tasks/2026-08-12-execution-t1.md`
- `ai/harness/tasks/2026-08-12-execution-t2.md`
- `ai/harness/tasks/2026-08-12-execution-t3.md`
- `.specs/STATE.md`
- `.specs/features/auth-refresh-blacklist/spec.md`
- `.specs/features/auth-refresh-blacklist/design.md`
- `.specs/features/auth-refresh-blacklist/tasks.md`
- `prisma/schema/auth.prisma`
- `src/auth/domain/entities/*` e `src/auth/domain/repositories/*`
- `src/auth/infrastructure/persistence/postgres/postgres-blacklist.repository.ts`
- `src/auth/application/use-cases/login.use-case.ts`
- `src/auth/interface/controllers/auth.controller.ts`
- `src/auth/auth.module.ts`
- `src/core/auth/auth.module.ts` *(removido no PR #190, unido a `src/auth/auth.module.ts`)* e `src/auth/infrastructure/strategies/jwt.strategy.ts`
- `src/core/cache/cache.service.ts`
- `docs/adr/0007-auth-refresh-token-and-blacklist.md`
- `package.json`

<!-- ai:section id="harness.search.auth-refresh-blacklist-spec-analysis.findings" category="search" tags="findings,gaps,risks,status" -->

## Descobertas

### 1. Visão Geral e Status Atual da Execução
A spec em execução é a feature **Auth Refresh Token and Blacklist** (`.specs/features/auth-refresh-blacklist/`), que endereça 3 requisitos principais:
- **AUTH-SEC-01 (P1 - MVP):** Gestão de Refresh Tokens e Blacklist de JWT por `jti` no Postgres (abstraídos por interfaces de repositório com `Symbol`).
- **AUTH-SEC-02 (P2):** Auditoria assíncrona de tentativas de login (`LoginAudit`) orientada a eventos.
- **AUTH-SEC-03 (P3):** Limpeza automática (Cronjob) e manual (`POST /auth/cleanup`) de tokens expirados.

O plano possui **15 tarefas (T1 a T15) distribuídas em 4 fases**. Atualmente, **3 de 15 tarefas (20%) estão concluídas**:
- **T1 (Concluída):** Modelos `RefreshToken`, `BlacklistedToken` e `LoginAudit` adicionados em `prisma/schema/auth.prisma` com `@@schema("auth")`.
- **T2 (Concluída):** Entidades ricas `RefreshToken` e `LoginAudit` (herdando de `Entity<Props>`) e contratos `BlacklistRepository`, `RefreshTokenRepository` e `LoginAuditRepository` criados com 100% de cobertura unitária.
- **T3 (Concluída):** `PostgresBlacklistRepository` implementado e testado unitariamente.
- **Bloqueio imediato registrado no `STATE.md`:** As tarefas T1, T2 e T3 aguardam seus respectivos **commits atômicos** pelo usuário antes do início da **T4** (`PostgresRefreshTokenRepository`).

### 2. Gaps Técnicos e Riscos Identificados na Spec para T4–T15
A análise cruzada entre `spec.md`, `design.md`, `tasks.md` e o código atual revelou **7 pontos de atenção** que precisam ser considerados antes/durante a execução das próximas tarefas:

1. **Dependências ausentes no `package.json` (Impacta T6 e T7):**
   - A **T6** especifica o uso de `@nestjs/event-emitter` e a **T7** especifica o uso de `@nestjs/schedule` (`@Cron`), mas **nenhum dos dois pacotes está instalado no `package.json`**.
2. **Ausência de Migration do Prisma para Testes E2E (Impacta T8, T10, T11, T13, T15):**
   - A **T1** alterou `prisma/schema/auth.prisma` e gerou o Prisma Client para compilação e testes unitários mockados, mas ainda não há migration em `prisma/migrations/` criando as tabelas `refresh_tokens`, `blacklisted_tokens` e `login_audits` no banco real exigido pelos testes E2E (`Gate: full`).
3. **Propagação de `jti` e `exp` no `UserSession` (Impacta T11, T14 e T15):**
   - O `LogoutUseCase` (**T14**) precisa revogar o JWT atual chamando `blacklistRepository.revoke(jti, expiresAt)`. Contudo, `JwtStrategy.validate()` (`src/auth/infrastructure/strategies/jwt.strategy.ts`) hoje retorna `UserSession` apenas com `{ sub, email, roles, permissions }`. Na **T11**, é indispensável incluir `jti` (e `exp`) no `UserSession` (ou extrair do token) para que o `POST /auth/logout` (**T15**) tenha esses dados em mãos.
4. **Injeção entre `AuthModule` (Core) e `AuthFeatureModule` (Impacta T11):**
   - `JwtStrategy` pertence ao `AuthModule` global (`src/core/auth/auth.module.ts`), enquanto `PostgresBlacklistRepository` pertence ao módulo `src/auth/auth.module.ts` (`AuthFeatureModule`). Será necessário exportar `BLACKLIST_REPOSITORY` (ou registrá-lo no Core) cuidando para não criar dependência circular entre os módulos.
   - **Nota (PR #190):** resolvido. Os dois módulos viraram um só `AuthModule`, em `src/auth/auth.module.ts` (`AD-006`).
5. **Auditoria em Falhas de Login (Impacta T6 e T9):**
   - O `spec.md` (P2, AC1) exige emitir evento tanto no sucesso quanto na falha de login (`status: "SUCCESS" | "FAILED"`, `userId` opcional). Porém, a descrição da **T6** e da **T9** no `tasks.md` cita apenas `UserLoggedInEvent`, sem explicitar a emissão do evento nos caminhos de erro (`UnauthorizedError` / `ForbiddenError`) dentro do `LoginUseCase` nem o uso do `PinoLogger` (regra `logging.md`).
6. **Sincronização do TTL do Cookie HTTP-Only no Login (Impacta T9 e T10):**
   - A **T9** reduz o TTL do Access Token de `1d` para `15m`, mas o `AuthController.login` (`src/auth/interface/controllers/auth.controller.ts`) hoje define um cookie `accessToken` com `maxAge: 86400000` (1 dia) e não define cookie/retorno padronizado para o `refreshToken` nem utiliza versionamento/Swagger/Zod DTO de resposta.
7. **Nomenclatura de Interfaces (`design.md`/`tasks.md` vs Código Real):**
   - Os documentos da spec usam prefixo `I` (`IBlacklistRepository`, `IRefreshTokenRepository`, `ILoginAuditRepository`), mas o código implementado em T2/T3 seguiu a convenção real do projeto sem prefixo `I` (`BlacklistRepository`, `RefreshTokenRepository`, `LoginAuditRepository` + tokens `Symbol`).

### 3. Racional do Postgres + Cronjob para Emular TTL (ADR 0007)
Conforme documentado em `docs/adr/0007-auth-refresh-token-and-blacklist.md`, `spec.md` e `STATE.md` (AD-001):
- **Persistência no Postgres:** Tanto a Blacklist (`blacklisted_tokens`) quanto os Refresh Tokens (`refresh_tokens`) são salvos no schema `auth` do PostgreSQL via Prisma, com uma coluna explícita `expiresAt`.
- **Emulação de TTL via Cron + Endpoint HTTP:** Como o Postgres não expira registros nativamente como o `EX` do Redis, a expiração física é feita por uma rotina de limpeza (`cleanupExpired()` com `DELETE WHERE expiresAt < NOW()`) disparada tanto por `@Cron()` (`AuthCleanupService` na T7) quanto manualmente via `POST /auth/cleanup` (`AuthCleanupController` na T8). Na leitura do Refresh Token, a validade lógica também é checada em tempo real (`RefreshToken.isValid` verifica `!isRevoked && expiresAt > new Date()`).
- **Por que foi escolhido assim (e observação sobre o Redis existente):** A ADR 0007 justificou o uso do Postgres para garantir consistência ACID transacional, evitar dependência obrigatória de um cluster Redis ativo (já que no `CacheService` atual o Redis é opcional via `CACHE_ENABLED=false` e opera em modo *fail-open*) e manter Inversão de Dependência (DIP) via interfaces `BlacklistRepository` e `RefreshTokenRepository`, permitindo trocar para `RedisBlacklistRepository` no futuro sem alterar os Use Cases.
- **Viabilidade de Troca por Redis via SOLID (DIP, OCP e ISP):**
  - Graças aos tokens de injeção `BLACKLIST_REPOSITORY` e `REFRESH_TOKEN_REPOSITORY`, os Use Cases e a `JwtStrategy` dependem exclusivamente das abstrações (DIP) e permanecem fechados para modificação e abertos para extensão (OCP).
  - A troca exige apenas criar `RedisBlacklistRepository` / `RedisRefreshTokenRepository` em `infrastructure/` e alterar o `useClass` no módulo NestJS (podendo inclusive ser híbrido: Blacklist no Redis para leituras `O(1)` em cada request + Refresh Token e Audit no Postgres).
  - Único ponto de atenção de SOLID (**ISP — Interface Segregation Principle**): o método `cleanupExpired(): Promise<number>` está acoplado aos contratos `BlacklistRepository` e `RefreshTokenRepository`. Em uma implementação Redis (que usa TTL nativo `EX`), esse método precisaria retornar `0` (*no-op*), ou ser segregado em uma interface dedicada (ex.: `ExpirableTokenStore`) caso se deseje pureza estrita de ISP.

<!-- ai:doc-end id="harness.search.auth-refresh-blacklist-spec-analysis" -->

---
**Solicitado por:** gustavo._henrique@hotmail.com
