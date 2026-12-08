---
id: harness.changes.fix-t1-t3-lint-imports-coverage
title: Correção de Lint, Imports e Cobertura nas Tarefas T1 a T3 (Auth Refresh & Blacklist)
kind: context
category: changes
status: active
owner: product-engineering
audience:
  - developers
  - ai-agents
tags:
  - auth
  - lint
  - coverage
  - naming-conventions
  - tlc-spec-driven
created_at: 2026-11-12
updated_at: 2026-11-12
related:
  - path: ../search/2026-11-12-validate-in-progress-auth-changes.md
    label: Auditoria das Mudanças em Andamento
    relation: implements
  - path: ../../../.specs/features/auth-refresh-blacklist/tasks.md
    label: Tarefas da Feature Auth Refresh/Blacklist
    relation: references
---

<!-- ai:doc id="harness.changes.fix-t1-t3-lint-imports-coverage" category="changes" kind="context" status="active" -->
<!-- ai:tags auth lint coverage naming-conventions tlc-spec-driven -->
<!-- ai:audience developers ai-agents -->

# Correção de Lint, Imports e Cobertura nas Tarefas T1 a T3

<!-- ai:section id="harness.changes.fix-t1-t3-lint-imports-coverage.objective" category="changes" tags="objective,quality-gate" -->

## Objetivo da Mudança
Sanar todas as pendências apontadas na auditoria técnica das tarefas **T1, T2 e T3** da feature `auth-refresh-blacklist` (erros de ESLint, uso de caminhos relativos longos em vez de path aliases `@/`, cobertura incompleta de testes unitários nas entidades de domínio e caminhos de controllers na documentação da spec) para liberar a criação dos commits atômicos.

<!-- ai:section id="harness.changes.fix-t1-t3-lint-imports-coverage.files" category="changes" tags="files,modified" -->

## Arquivos Modificados/Criados
- Modificado: `src/auth/domain/repositories/login-audit.repository.ts`
- Modificado: `src/auth/domain/repositories/refresh-token.repository.ts`
- Modificado: `src/auth/domain/entities/refresh-token.entity.ts`
- Modificado: `src/auth/domain/entities/refresh-token.entity.spec.ts`
- Modificado: `src/auth/domain/entities/login-audit.entity.ts`
- Modificado: `src/auth/domain/entities/login-audit.entity.spec.ts`
- Modificado: `src/auth/infrastructure/persistence/postgres/postgres-blacklist.repository.ts`
- Modificado: `src/auth/infrastructure/persistence/postgres/postgres-blacklist.repository.spec.ts`
- Modificado: `.specs/features/auth-refresh-blacklist/tasks.md`
- Modificado: `.specs/features/auth-refresh-blacklist/design.md`

<!-- ai:section id="harness.changes.fix-t1-t3-lint-imports-coverage.rationale" category="changes" tags="rationale,eslint,coverage,ddd" -->

## Racional Técnico
1. **Resolução do ESLint (`npm run lint`):**
   - Removido o import não utilizado `LoginAudit` em `login-audit.repository.ts`.
   - Adicionado o cabeçalho de supressão controlada `/* eslint-disable @typescript-eslint/no-unsafe-* */` para o mock `prismaService: any` em `postgres-blacklist.repository.spec.ts`, mantendo total consistência com os demais testes de repositórios Prisma do projeto (`prisma-user.repository.spec.ts`).
2. **Padronização de Path Aliases (`naming-conventions.md`):**
   - Substituídos todos os imports relativos profundos (`../../../core/...` e `../../../../core/...`) pelos aliases `@/core/...` e `@/auth/...`.
3. **Cobertura de 100% nas Entidades e Contratos (`npm run test:cov`):**
   - Expandidos os testes em `refresh-token.entity.spec.ts` e `login-audit.entity.spec.ts` para exercitar todos os getters, criação com `id`/`createdAt` customizados, o método `revoke()` e os barrel files (`index.ts`), elevando a cobertura de statements, functions e lines de todo o projeto para **100%**.
4. **Alinhamento de Estrutura de Pastas (`folder-structure.md`):**
   - Atualizadas as referências de `src/auth/presentation/` para `src/auth/interface/controllers/` em `tasks.md` e `design.md` (tarefas T8, T10, T13 e T15).

<!-- ai:doc-end id="harness.changes.fix-t1-t3-lint-imports-coverage" -->

---
**Solicitado por:** gustavo._henrique@hotmail.com

