---
id: docs.flow.revoke-session-use-case
title: Revoke Session Use Case Flow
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

<!-- ai:doc id="docs.flow.revoke-session-use-case" category="flow" kind="documentation" status="active" -->
<!-- ai:tags flow mermaid use-case auth sessions -->
<!-- ai:audience developers ai-agents -->

# Fluxo: Revoke Session Use Case

Este arquivo documenta a revogação remota de uma sessão (dispositivo) do próprio usuário.

```mermaid
flowchart TD
    Start(["Início: RevokeSessionUseCase.execute(userId, sessionId)"]) --> Find["SessionRepository.findById"]
    Find --> Check{"Session existe, está ativa e pertence ao usuário?"}
    Check -- "Não" --> Err1["Log error + Throw EntityNotFoundError"]
    Check -- "Sim" --> Blacklist["BlacklistRepository.revoke do currentJti (15 min)"]
    Blacklist --> RevokeTokens["RefreshTokenRepository.revokeBySessionId"]
    RevokeTokens --> RevokeSession["SessionRepository.revoke"]
    RevokeSession --> End(["Fim: Retorna void"])
```

<!-- ai:doc-end id="docs.flow.revoke-session-use-case" -->
