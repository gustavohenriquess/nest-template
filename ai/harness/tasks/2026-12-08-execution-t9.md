---
id: harness.execution.t9
title: Implementação - T9 (Update LoginUseCase)
kind: task
category: creation
status: active
owner: product-engineering
audience:
  - developers
  - ai-agents
tags:
  - execute
  - use-case
  - login
  - jwt
  - refresh-token
  - audit
  - auth
  - tdd
created_at: 2026-12-08
updated_at: 2026-12-08
related:
  - path: ../../../.specs/features/auth-refresh-blacklist/tasks.md
    label: Tarefas da Feature
    relation: implements
  - path: ../../../.specs/features/auth-refresh-blacklist/spec.md
    label: Especificação da Feature
    relation: references
---

<!-- ai:doc id="harness.execution.t9" category="creation" kind="task" status="active" -->
<!-- ai:tags execute use-case login jwt refresh-token audit auth tdd -->
<!-- ai:audience developers ai-agents -->

# Implementação: T9 (Update `LoginUseCase`)

> **Nota (PR #190):** caminhos e nomes atualizados. A `JwtStrategy`, os guards e a porta `BlacklistRepository` saíram de `src/core/auth`, e o `AuthFeatureModule` virou o único `AuthModule`, em `src/auth/auth.module.ts`, sem `@Global()` (`AD-006`).

<!-- ai:section id="harness.execution.t9.objective" category="creation" tags="objective,login,jwt" -->

## Objetivo
Cumprir a etapa de **Execute** do *TLC Spec-Driven* para a **Tarefa T9**, atualizando o `LoginUseCase` e o `AuthModule` para emitir JWT com TTL de `15m` e `jti` UUIDv4, gerar e persistir Refresh Token (`7d`) via `RefreshTokenRepository`, e emitir eventos de auditoria `UserLoggedInEvent` tanto em sucesso quanto em falha de login.

<!-- ai:section id="harness.execution.t9.files" category="creation" tags="files,changed" -->

## Arquivos Modificados/Criados
- Modificado: `src/auth/application/use-cases/login.use-case.spec.ts`
- Modificado: `src/auth/application/use-cases/login.use-case.ts`
- Modificado: `src/auth/auth.module.ts` (`expiresIn: '15m'`, registro de `REFRESH_TOKEN_REPOSITORY`, `PostgresLoginAuditRepository`, `LOGIN_AUDIT_REPOSITORY` e `LoginAuditListener`)
- Modificado: `src/auth/interface/controllers/auth.controller.spec.ts` (alinhamento do tipo de retorno esperado com `refreshToken`)
- Modificado: `.specs/features/auth-refresh-blacklist/tasks.md`
- Modificado: `.specs/STATE.md`

<!-- ai:section id="harness.execution.t9.rationale" category="creation" tags="rationale,jti,ttl,audit" -->

## Racional Técnico
1. **TTL de 15m e `jti` UUIDv4:** `JwtModule.registerAsync` em `AuthModule` foi atualizado de `1d` para `15m`, e `LoginUseCase` gera `jti = randomUUID()` no payload do access token.
2. **Emissão de Refresh Token (`7d`):** `LoginUseCase` injeta `REFRESH_TOKEN_REPOSITORY` e cria o refresh token com expiração de 7 dias associado ao `user.id` e `jti`, retornando `{ accessToken, refreshToken }`.
3. **Auditoria de Sucesso e Falha (`UserLoggedInEvent`):** `LoginUseCase` aceita `metadata?: LoginMetadata` (`ipAddress`, `userAgent`) para manter compatibilidade até a T10, emite `UserLoggedInEvent` via `EventEmitter2` nos caminhos `SUCCESS` e `FAILED` (usuário não encontrado, senha incorreta, usuário inativo) e registra erros via `PinoLogger` antes de lançar `UnauthorizedError`/`ForbiddenError` (`logging.md`).
4. **Gates:** `npm run lint` (0 erros/warnings), `npm run build` (0 erros) e `npm run test:cov` (82 suítes, 408 testes; `login.use-case.ts`: 100% Stmts/Funcs/Lines; global: 100% Stmts/Funcs/Lines) passaram integralmente.

<!-- ai:doc-end id="harness.execution.t9" -->

---
**Solicitado por:** gustavo._henrique@hotmail.com
