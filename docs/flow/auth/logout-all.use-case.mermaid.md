---
id: docs.flow.logout-all-use-case
title: Logout All Use Case Flow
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
  - logout
related:
  - path: ../../adr/0007-auth-refresh-token-and-blacklist.md
    label: Auth Refresh Token & Blacklist ADR
    relation: reference
---

<!-- ai:doc id="docs.flow.logout-all-use-case" category="flow" kind="documentation" status="active" -->
<!-- ai:tags flow mermaid use-case auth logout -->
<!-- ai:audience developers ai-agents -->

# Fluxo: Logout All Use Case

Este arquivo documenta a revogação de todas as sessões do usuário. O fluxo também roda quando um usuário é removido: `DeleteUserUseCase` emite `users.user.deleted` e o `UserDeletedListener` do Auth chama este use case.

```mermaid
flowchart TD
    Start(["Início: LogoutAllUseCase.execute(input)"]) --> Find["SessionRepository.findActiveByUserId"]
    Find --> CheckExcept{"exceptCurrent = true e currentSid informado?"}
    CheckExcept -- "Sim" --> Filter["Exclui a sessão atual dos alvos"] --> Collect
    CheckExcept -- "Não" --> Collect["Coleta os currentJtis das sessões alvo"]

    Collect --> CheckCurrentJti{"exceptCurrent = false e currentJti informado?"}
    CheckCurrentJti -- "Sim" --> AddJti["Inclui o currentJti com a expiração do JWT"] --> Blacklist
    CheckCurrentJti -- "Não" --> Blacklist["BlacklistRepository.revokeMany"]

    Blacklist --> RevokeTokens["RefreshTokenRepository.revokeAllForUser (preserva a sessão excluída dos alvos)"]
    RevokeTokens --> RevokeSessions["SessionRepository.revokeAllForUser (preserva a sessão excluída dos alvos)"]
    RevokeSessions --> End(["Fim: Retorna void"])
```

<!-- ai:doc-end id="docs.flow.logout-all-use-case" -->
