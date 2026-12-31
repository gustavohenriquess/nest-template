---
id: docs.flow.get-sessions-use-case
title: Get Sessions Use Case Flow
kind: documentation
category: flow
status: active
audience:
  - developers
  - ai-agents
tags:
  - flow
  - mermaid
  - use-case
  - auth
  - sessions
related:
  - path: ../../adr/0007-auth-refresh-token-and-blacklist.md
    label: Auth Refresh Token & Blacklist ADR
    relation: reference
---

<!-- ai:doc id="docs.flow.get-sessions-use-case" category="flow" kind="documentation" status="active" -->
<!-- ai:tags flow mermaid use-case auth sessions -->
<!-- ai:audience developers ai-agents -->

# Fluxo: Get Sessions Use Case

Este arquivo documenta a listagem das sessões ativas do usuário autenticado.

```mermaid
flowchart TD
    Start(["Início: GetSessionsUseCase.execute(userId, currentSessionId)"]) --> Find["SessionRepository.findActiveByUserId (não revogadas e não expiradas)"]
    Find --> Map["Mapeia cada Session para ActiveSessionOutput"]
    Map --> CheckCurrent{"session.id é igual a currentSessionId?"}
    CheckCurrent -- "Sim" --> Current["isCurrent = true"] --> End
    CheckCurrent -- "Não" --> Other["isCurrent = false"] --> End(["Fim: Retorna ActiveSessionOutput[]"])
```

<!-- ai:doc-end id="docs.flow.get-sessions-use-case" -->
