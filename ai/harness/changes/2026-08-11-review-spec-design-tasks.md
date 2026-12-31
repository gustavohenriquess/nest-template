---
id: harness.changes.review-spec-design-tasks
title: Revisão Microscópica Ponta a Ponta - Refinamentos Finais
kind: context
category: changes
status: active
audience:
  - developers
  - ai-agents
tags:
  - review
  - auth
  - tlc
  - fix
related: 
  - path: ../../../.specs/features/auth-refresh-blacklist/tasks.md
    label: Tarefas da Feature
    relation: modifies
  - path: ../../../.specs/features/auth-refresh-blacklist/spec.md
    label: Especificação da Feature
    relation: modifies
---

<!-- ai:doc id="harness.changes.review-spec-design-tasks" category="changes" kind="context" status="active" -->
<!-- ai:tags review auth tlc fix -->

# Revisão Microscópica de Especificação, Design e Tasks

## Objetivo da Mudança
O usuário solicitou uma revisão final pente-fino cruzando todos os arquivos da feature (`spec.md`, `design.md`, `tasks.md`) em busca de inconsistências lógicas, dependências falsas ou furos arquiteturais antes de autorizar a execução.

## Arquivos Modificados/Criados
- Modificado: `.specs/features/auth-refresh-blacklist/spec.md`
- Modificado: `.specs/features/auth-refresh-blacklist/tasks.md`

## Racional Técnico
Foram encontrados e corrigidos os seguintes micro-problemas lógicos:
1. **Falsa Dependência de Eventos**: A tarefa do `LoginUseCase` (T9) dependia do `LoginAuditEventListener` (T6) nas tasks. Isso quebra o princípio de Event-Driven Architecture, pois quem *emite* não pode depender de quem *escuta*. A dependência foi desfeita. T9 e T6 operam paralelos, desacoplados.
2. **Coleta de IP/UserAgent**: Para que a auditoria saiba o IP, o `AuthController` (T10) precisava extrair essa meta-informação do request. Isso agora está explícito nos critérios de *Done* do T10.
3. **Inclusão do JTI**: O `LoginUseCase` (T9) agora exige explicitamente a geração de um UUIDv4 para ser injetado como `jti` no Payload do JWT. Sem isso a Blacklist seria cega.
4. **Falta do Diagrama Visual**: A matriz visual `Phase Execution Map` exigida pelo framework não havia sido renderizada. Foi adicionada com as 15 tarefas mapeadas graficamente.
5. **Rastreabilidade Falsa**: O `spec.md` dizia que 3 requisitos não estavam mapeados nas tarefas, quando na verdade estavam. A tabela de `Requirement Traceability` foi atualizada de `⚠️` para `✅`.

A base está perfeitamente selada.

---
**Solicitado por:** gustavo._henrique@hotmail.com
