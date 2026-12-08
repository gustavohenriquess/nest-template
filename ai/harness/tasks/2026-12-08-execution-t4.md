---
id: harness.execution.t4
title: Implementação - T4 (PostgresRefreshTokenRepository)
kind: task
category: creation
status: active
owner: product-engineering
audience:
  - developers
  - ai-agents
tags:
  - execute
  - repository
  - auth
  - tdd
  - refresh-token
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

<!-- ai:doc id="harness.execution.t4" category="creation" kind="task" status="active" -->
<!-- ai:tags execute repository auth tdd refresh-token -->
<!-- ai:audience developers ai-agents -->

# Implementação: T4 (PostgresRefreshTokenRepository)

<!-- ai:section id="harness.execution.t4.objective" category="creation" tags="objective,tdd" -->

## Objetivo
Cumprir a etapa de **Execute** do *TLC Spec-Driven* para a **Tarefa T4**, implementando o repositório concreto `PostgresRefreshTokenRepository` aderente ao contrato de domínio `RefreshTokenRepository` com ciclo TDD e validações de gate.

<!-- ai:section id="harness.execution.t4.files" category="creation" tags="files,changed" -->

## Arquivos Modificados/Criados
- Criado: `src/auth/infrastructure/persistence/postgres/postgres-refresh-token.repository.spec.ts`
- Criado: `src/auth/infrastructure/persistence/postgres/postgres-refresh-token.repository.ts`
- Modificado: `.specs/features/auth-refresh-blacklist/tasks.md`
- Modificado: `.specs/STATE.md`

<!-- ai:section id="harness.execution.t4.rationale" category="creation" tags="rationale,security,sha256,soft-revoke" -->

## Racional Técnico
1. **Ciclo TDD (Red → Green):** A suíte unitária (`postgres-refresh-token.repository.spec.ts`) foi escrita primeiro com `PrismaService` mockado em memória, derivando os 9 casos de teste diretamente da `spec.md` e dos critérios `Done when` da T4.
2. **Hash SHA-256 em Repouso:** `create()` gera um token opaco de 256 bits (`randomBytes(32).toString('hex')`), persiste apenas o digest determinístico `SHA-256` na coluna `token` (garantindo lookup `O(log N)` via índice único e proteção em caso de vazamento do banco) e retorna o token bruto ao chamador. `findByToken()` aplica o mesmo `SHA-256` antes de consultar `findUnique`.
3. **Soft Revoke Idempotente:** `revoke()` e `revokeAllForUser()` utilizam `updateMany` setando `isRevoked: true`, evitando falhas `P2025` caso o registro já tenha sido removido e preservando tokens revogados até a expiração para suportar detecção de reuso (*replay attack*) conforme edge case da `spec.md`.
4. **Limpeza de Expirados (`cleanupExpired`):** Remove apenas registros com `expiresAt < new Date()` via `deleteMany` e retorna `result.count`.
5. **Gates:** `npm run test` (76 suítes, 385 testes), `npm run lint` (0 erros/warnings), `npm run build` (0 erros) e `npm run test:cov` (100% Stmts/Funcs/Lines no novo arquivo; 100% Stmts/Funcs/Lines globais) passaram integralmente.

<!-- ai:doc-end id="harness.execution.t4" -->

---
**Solicitado por:** gustavo._henrique@hotmail.com
