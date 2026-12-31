---
id: harness.execution.t6
title: Implementação - T6 (LoginAuditListener & UserLoggedInEvent)
kind: task
category: creation
status: active
owner: product-engineering
audience:
  - developers
  - ai-agents
tags:
  - execute
  - listener
  - events
  - auth
  - tdd
  - login-audit
  - event-emitter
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

<!-- ai:doc id="harness.execution.t6" category="creation" kind="task" status="active" -->
<!-- ai:tags execute listener events auth tdd login-audit event-emitter -->
<!-- ai:audience developers ai-agents -->

# Implementação: T6 (LoginAuditListener & UserLoggedInEvent)

> **Nota (PR #190):** caminhos e nomes atualizados. A `JwtStrategy`, os guards e a porta `BlacklistRepository` saíram de `src/core/auth`, e o `AuthFeatureModule` virou o único `AuthModule`, em `src/auth/auth.module.ts`, sem `@Global()` (`AD-006`).

<!-- ai:section id="harness.execution.t6.objective" category="creation" tags="objective,tdd,events" -->

## Objetivo
Cumprir a etapa de **Execute** do *TLC Spec-Driven* para a **Tarefa T6**, implementando o evento de domínio `UserLoggedInEvent`, o listener assíncrono `LoginAuditListener` via `@nestjs/event-emitter` e o registro global do `EventEmitterModule.forRoot()` no `AppModule`.

<!-- ai:section id="harness.execution.t6.files" category="creation" tags="files,changed" -->

## Arquivos Modificados/Criados
- Criado: `src/auth/domain/events/user-logged-in.event.ts`
- Criado: `src/auth/domain/events/index.ts`
- Criado: `src/auth/application/listeners/login-audit.listener.spec.ts`
- Criado: `src/auth/application/listeners/login-audit.listener.ts`
- Modificado: `src/app.module.ts`
- Modificado: `package.json` (configuração Jest `transform` + `transformIgnorePatterns` para ESM de `@nestjs/event-emitter@12.0.3`, além da dependência instalada pelo usuário)
- Modificado: `test/jest-e2e.json` (mesma configuração Jest `transform` + `transformIgnorePatterns`)
- Modificado: `.specs/features/auth-refresh-blacklist/tasks.md`
- Modificado: `.specs/STATE.md`

<!-- ai:section id="harness.execution.t6.rationale" category="creation" tags="rationale,async,esm,logging,isolation" -->

## Racional Técnico
1. **Evento de Domínio (`UserLoggedInEvent`):** Modela tanto sucesso (`SUCCESS`) quanto falha (`FAILED`) de login conforme P2 AC1 da `spec.md`, normalizando campos opcionais (`userId`, `ipAddress`, `userAgent`, `jti`) para `null`.
2. **Processamento Assíncrono & Isolamento de Erros:** `LoginAuditListener.handleUserLoggedIn` é decorado com `@OnEvent(USER_LOGGED_IN_EVENT, { async: true })`, injeta `LOGIN_AUDIT_REPOSITORY` (`type LoginAuditRepository`) e `PinoLogger` (`@InjectPinoLogger`), e envolve `logAttempt()` em `try/catch` para logar falhas de banco (`err`, `userId`, `status`, `jti` — sem PII como IP/User-Agent no log de erro) sem relançar exceções, garantindo que falhas de auditoria nunca quebrem o login.
3. **Adaptação ESM no Jest para `@nestjs/event-emitter@12.0.3`:** O pacote `@nestjs/event-emitter@12.0.3` (compatível com NestJS 11/12) distribui arquivos ESM (`"type": "module"`). Como o Jest ignorava `node_modules` por padrão, ajustou-se `transform` (JS com `allowJs: true`, `module: "commonjs"`) e `transformIgnorePatterns: ["/node_modules/(?!@nestjs/event-emitter/)"]` em `package.json` e `test/jest-e2e.json`.
4. **Registro do Event Bus:** Adicionado `EventEmitterModule.forRoot()` em `src/app.module.ts`. O registro de `LoginAuditListener` e dos repositórios em `AuthModule` permanece para a Fase 4 conforme planejado.
5. **Gates:** `npm run test` (78 suítes, 394 testes), `npm run lint` (0 erros/warnings), `npm run build` (0 erros) e `npm run test:cov` (`user-logged-in.event.ts`: 100% Stmts/Branch/Funcs/Lines; `login-audit.listener.ts`: 100% Stmts/Funcs/Lines; global: 100% Stmts/Funcs/Lines e 87.12% Branch) passaram integralmente.

<!-- ai:doc-end id="harness.execution.t6" -->

---
**Solicitado por:** gustavo._henrique@hotmail.com
