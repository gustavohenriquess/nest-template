---
id: harness.execution.t7
title: Implementação - T7 (AuthCleanupService & ScheduleModule)
kind: task
category: creation
status: active
owner: product-engineering
audience:
  - developers
  - ai-agents
tags:
  - execute
  - service
  - cron
  - schedule
  - auth
  - tdd
  - isp
created_at: 2026-12-08
updated_at: 2026-12-08
related:
  - path: ../../../.specs/features/auth-refresh-blacklist/tasks.md
    label: Tarefas da Feature
    relation: implements
  - path: ../../../.specs/STATE.md
    label: Decisão Arquitetural AD-002
    relation: references
---

<!-- ai:doc id="harness.execution.t7" category="creation" kind="task" status="active" -->
<!-- ai:tags execute service cron schedule auth tdd isp -->
<!-- ai:audience developers ai-agents -->

# Implementação: T7 (AuthCleanupService & ScheduleModule)

<!-- ai:section id="harness.execution.t7.objective" category="creation" tags="objective,tdd,cron" -->

## Objetivo
Cumprir a etapa de **Execute** do *TLC Spec-Driven* para a **Tarefa T7**, implementando o serviço `AuthCleanupService` com agendamento `@Cron(CronExpression.EVERY_HOUR)` e injeção opcional dos repositórios segregados (`CLEANABLE_TOKEN_REPOSITORIES`), além de registrar `ScheduleModule.forRoot()` no `AppModule`, concluindo a Fase 3 (Application).

<!-- ai:section id="harness.execution.t7.files" category="creation" tags="files,changed" -->

## Arquivos Modificados/Criados
- Criado: `src/auth/application/services/auth-cleanup.service.spec.ts`
- Criado: `src/auth/application/services/auth-cleanup.service.ts`
- Modificado: `src/app.module.ts` (`ScheduleModule.forRoot()`)
- Modificado: `package.json` e `test/jest-e2e.json` (`transformIgnorePatterns` atualizado para incluir `@nestjs/schedule`)
- Modificado: `.specs/features/auth-refresh-blacklist/tasks.md`
- Modificado: `.specs/STATE.md`

<!-- ai:section id="harness.execution.t7.rationale" category="creation" tags="rationale,isp,cron,logging" -->

## Racional Técnico
1. **Injeção Opcional via ISP (`AD-002`):** `AuthCleanupService` injeta `@Optional() @Inject(CLEANABLE_TOKEN_REPOSITORIES) cleanableRepositories: CleanableRepository[] = []`, permitindo que a aplicação funcione normalmente mesmo quando todos os repositórios migrarem para armazenamentos com TTL nativo (ex.: Redis).
2. **Execução Sequencial & Observabilidade:** `runCleanup()` executa `cleanupExpired()` sequencialmente em cada repositório registrado (evitando picos simultâneos no pool do Postgres), soma os registros removidos e registra `deletedCount` e `repositoriesCount` via `PinoLogger`. Em caso de falha, loga via `logger.error` antes de relançar a exceção (`logging.md`).
3. **Compatibilidade Jest ESM (`@nestjs/schedule@12.0.4`):** Atualizado `transformIgnorePatterns` em `package.json` e `test/jest-e2e.json` para `"/node_modules/(?!@nestjs/(event-emitter|schedule)/)"`.
4. **Gates:** `npm run lint` (0 erros/warnings), `npm run build` (0 erros) e `npm run test:cov` (79 suítes, 399 testes; `auth-cleanup.service.ts`: 100% Stmts/Funcs/Lines; global: 100% Stmts/Funcs/Lines e 87.03% Branch) passaram integralmente.

<!-- ai:doc-end id="harness.execution.t7" -->

---
**Solicitado por:** gustavo._henrique@hotmail.com
