---
id: harness.changes.tasks-auth-blacklist-logout-fix
title: Planejamento de Tarefas (TLC Tasks) - Inclusão do Fluxo de Logout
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
  - logout
related: 
  - path: ../../../.specs/features/auth-refresh-blacklist/tasks.md
    label: Tarefas da Feature
    relation: modifies
  - path: ../../../.specs/features/auth-refresh-blacklist/design.md
    label: Design da Feature
    relation: modifies
  - path: ../../../.specs/features/auth-refresh-blacklist/spec.md
    label: Especificação da Feature
    relation: modifies
---

<!-- ai:doc id="harness.changes.tasks-auth-blacklist-logout-fix" category="changes" kind="context" status="active" -->
<!-- ai:tags tasks auth tlc fix logout -->

# Revisão de Ponta a Ponta: Descoberta e Correção do Fluxo de Logout

## Objetivo da Mudança
O usuário solicitou uma revisão holística (Spec -> Design -> Tasks) para encontrar inconsistências. Identificou-se um *gap* crítico: embora os Repositórios de Blacklist e RefreshToken estivessem previstos com o método `revoke()`, nenhum *UseCase* ou *Controller* havia sido mapeado para expor a ação de **Logout** (Revogação Manual de Sessão) demandada pela Spec (AC 3 do P1).

## Arquivos Modificados/Criados
- Modificado: `.specs/features/auth-refresh-blacklist/spec.md`
- Modificado: `.specs/features/auth-refresh-blacklist/design.md`
- Modificado: `.specs/features/auth-refresh-blacklist/tasks.md`

## Racional Técnico
O ajuste corrigiu a inconsistência de ponta a ponta:
1. **Spec**: O critério de teste do P1 foi atualizado para referenciar explicitamente a rota `POST /auth/logout`.
2. **Design**: Inserido o `LogoutUseCase` na arquitetura e no diagrama (camada Application).
3. **Tasks**: Adicionadas duas novas tarefas à *Execution Plan* (agora com 15 tarefas totais):
   - **T14**: `LogoutUseCase` (Testes Unitários)
   - **T15**: Endpoint `POST /auth/logout` no Controller (Testes E2E)

Com essa correção, o ciclo de vida completo do token (Emitir -> Usar -> Renovar -> Revogar -> Limpar por Cron) está 100% coberto pelo planejamento e pronto para implementação (Execute).

---
**Solicitado por:** gustavo._henrique@hotmail.com
