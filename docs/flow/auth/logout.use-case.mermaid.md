---
id: docs.flow.logout-use-case
title: Logout Use Case Flow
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

<!-- ai:doc id="docs.flow.logout-use-case" category="flow" kind="documentation" status="active" -->
<!-- ai:tags flow mermaid use-case auth logout -->
<!-- ai:audience developers ai-agents -->

# Fluxo: Logout Use Case

Este arquivo documenta o encerramento da sessão do dispositivo atual a partir do access token, do refresh token ou de ambos.

```mermaid
flowchart TD
    Start(["Início: LogoutUseCase.execute(input)"]) --> CheckJti{"input.jti foi informado?"}
    CheckJti -- "Sim" --> UseClaims["Usa os claims recebidos"] --> CheckRefresh
    CheckJti -- "Não" --> CheckAccess{"accessToken é válido, tem jti e não está na blacklist?"}
    CheckAccess -- "Sim" --> Decode["Extrai sub, sid, jti e exp"] --> CheckRefresh
    CheckAccess -- "Não" --> NoClaims["Sem claims"] --> CheckRefresh

    CheckRefresh{"refreshToken foi enviado?"}
    CheckRefresh -- "Sim" --> FindToken["RefreshTokenRepository.findByToken pelo hash"] --> CheckOwner
    CheckRefresh -- "Não" --> CheckAny

    CheckOwner{"Token pertence a outro usuário?"}
    CheckOwner -- "Sim" --> Ignore["Log warn e ignora o refresh token"] --> CheckAny
    CheckOwner -- "Não" --> CheckAny{"Há claims ou refresh token utilizável?"}

    CheckAny -- "Não" --> Err1["Log error + Throw UnauthorizedError"]
    CheckAny -- "Sim" --> Blacklist["BlacklistRepository.revokeMany: jti do JWT, jti do refresh token e currentJti da Session"]

    Blacklist --> CheckSession{"sessionId conhecido? (sid ou refresh token)"}
    CheckSession -- "Sim" --> RevokeSession["Revoga RefreshTokens da sessão e a Session"] --> End
    CheckSession -- "Não (token legado)" --> RevokeByJti["Revoga RefreshTokens e Sessions pelo jti"] --> End(["Fim: Retorna void"])
```

<!-- ai:doc-end id="docs.flow.logout-use-case" -->
