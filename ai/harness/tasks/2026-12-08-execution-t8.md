---
id: harness.execution.t8
title: Implementação - T8 (AuthCleanupController & CleanupApiKeyGuard)
kind: task
category: creation
status: active
owner: product-engineering
audience:
  - developers
  - ai-agents
tags:
  - execute
  - controller
  - guard
  - api-key
  - auth
  - e2e
  - tdd
created_at: 2026-12-08
updated_at: 2026-12-08
related:
  - path: ../../../.specs/features/auth-refresh-blacklist/tasks.md
    label: Tarefas da Feature
    relation: implements
  - path: ../../../.specs/features/auth-refresh-blacklist/design.md
    label: Design Arquitetural da Feature
    relation: references
---

<!-- ai:doc id="harness.execution.t8" category="creation" kind="task" status="active" -->
<!-- ai:tags execute controller guard api-key auth e2e tdd -->
<!-- ai:audience developers ai-agents -->

# Implementação: T8 (AuthCleanupController & `CleanupApiKeyGuard`)

> **Nota (PR #190):** caminhos e nomes atualizados. A `JwtStrategy`, os guards e a porta `BlacklistRepository` saíram de `src/core/auth`, e o `AuthFeatureModule` virou o único `AuthModule`, em `src/auth/auth.module.ts`, sem `@Global()` (`AD-006`).

<!-- ai:section id="harness.execution.t8.objective" category="creation" tags="objective,cleanup,api-key" -->

## Objetivo
Cumprir a etapa de **Execute** do *TLC Spec-Driven* para a **Tarefa T8** (início da Fase 4 — Integration), expondo o endpoint `POST /api/v1/auth/cleanup` protegido por API Key estática (`x-api-key`) para triggers externos de infraestrutura e validando o fluxo completo com testes unitários e E2E (`Gate: full`).

<!-- ai:section id="harness.execution.t8.files" category="creation" tags="files,changed" -->

## Arquivos Modificados/Criados
- Modificado: `src/core/config/env.schema.ts` e `src/core/config/env.schema.spec.ts` (`CLEANUP_API_KEY` opcional com mínimo de 16 caracteres)
- Modificado: `test/setup-env.ts` (fallback de `CLEANUP_API_KEY` para suíte E2E)
- Criado: `src/core/auth/decorators/api-key.decorator.ts` e `api-key.decorator.spec.ts`
- Criado: `src/auth/interface/guards/api-key.guard.ts` e `api-key.guard.spec.ts`
- Modificado: `src/core/auth/auth.module.ts` (exporta `ApiKeyGuard`) *(removido no PR #190, unido a `src/auth/auth.module.ts`)*
- Criado: `src/auth/interface/controllers/auth-cleanup.controller.ts` e `auth-cleanup.controller.spec.ts` (`@ApiKey('CLEANUP_API_KEY')`)
- Modificado: `src/auth/auth.module.ts` (importa `AuthModule` e registra `PostgresBlacklistRepository`, `PostgresRefreshTokenRepository`, `CLEANABLE_TOKEN_REPOSITORIES`, `AuthCleanupService` e `AuthCleanupController`)
- Criado: `test/auth-cleanup.e2e-spec.ts`
- Modificado: `.specs/features/auth-refresh-blacklist/tasks.md`
- Modificado: `.specs/STATE.md`

<!-- ai:section id="harness.execution.t8.rationale" category="creation" tags="rationale,security,timing-safe,e2e" -->

## Racional Técnico
1. **Proteção por API Key (`@Public()` + `CleanupApiKeyGuard`):** Como o `JwtAuthGuard` é global, a rota usa `@Public()` para bypassar o JWT e `@UseGuards(CleanupApiKeyGuard)` para validar o header `x-api-key` contra `CLEANUP_API_KEY` usando comparação em tempo constante (`timingSafeEqual` de `node:crypto`), lançando `401 Unauthorized` quando ausente, não configurada ou inválida.
2. **Configuração Segura (`env.schema.ts`):** `CLEANUP_API_KEY` foi adicionada como `.string().min(16).optional()` para não quebrar ambientes sem cron externo configurado, enquanto o guard nega acesso (`401`) se a chave não estiver definida.
3. **Wiring Multi-Provider (`AD-002`):** `AuthModule` conecta `PostgresBlacklistRepository` e `PostgresRefreshTokenRepository` ao token `CLEANABLE_TOKEN_REPOSITORIES`, alimentando `AuthCleanupService`.
4. **Gates (`full`):** `npm run lint` (0 erros/warnings), `npm run build` (0 erros), `npm run test:cov` (81 suítes, 406 testes; global 100% Stmts/Funcs/Lines e 87.04% Branch) e `npm run test:e2e` (6 suítes, 24 testes — validando `401` sem chave, `401` com chave inválida e `200` com deleção real apenas dos tokens expirados no Postgres) passaram integralmente.

<!-- ai:doc-end id="harness.execution.t8" -->

---
**Solicitado por:** gustavo._henrique@hotmail.com
