---
id: harness.changes.tasks-auth-blacklist-fix
title: Planejamento de Tarefas (TLC Tasks) - Correção de Granularidade
kind: context
category: changes
status: active
audience:
  - developers
  - ai-agents
tags:
  - tasks
  - auth
  - tlc
  - fix
related: 
  - path: ../../../.specs/features/auth-refresh-blacklist/tasks.md
    label: Tarefas da Feature
    relation: modifies
---

<!-- ai:doc id="harness.changes.tasks-auth-blacklist-fix" category="changes" kind="context" status="active" -->
<!-- ai:tags tasks auth tlc fix -->

# Planejamento de Tarefas (TLC Tasks): Correção de Granularidade

## Objetivo da Mudança
O usuário revisou as tarefas (Tasks) iniciais e identificou corretamente uma quebra na regra de co-localização de testes ("Test Co-location Validation"): as antigas tarefas T9 e T11 misturavam a Camada de Domínio (Use Cases, que exigem testes unitários) com a Camada de Apresentação (Controllers, que exigem testes E2E) na mesma tarefa.

## Arquivos Modificados/Criados
- Modificado: `.specs/features/auth-refresh-blacklist/tasks.md`

## Racional Técnico
Para resolver a infração e garantir que o modelo atômico seja respeitado rigorosamente:
1. A **T9** foi renomeada para atualizar apenas o `LoginUseCase` (marcada com teste **unitário**).
2. Uma nova **T10** foi criada para atualizar o `AuthController` consumindo a nova interface do Login (marcada com teste **e2e**).
3. A antiga **T11** foi quebrada de forma análoga em **T12** (`RefreshTokenUseCase` - **unitário**) e **T13** (Novo endpoint no `AuthController` - **e2e**).

A nova *Execution Plan* passou a ter 13 tarefas, todas 100% aderentes à matriz gerada.

---
**Solicitado por:** gustavo._henrique@hotmail.com
