---
id: docs.flow.refresh-token-use-case
title: Refresh Token Use Case Flow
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
  - refresh-token
related:
  - path: ../../adr/0007-auth-refresh-token-and-blacklist.md
    label: Auth Refresh Token & Blacklist ADR
    relation: reference
---

<!-- ai:doc id="docs.flow.refresh-token-use-case" category="flow" kind="documentation" status="active" -->
<!-- ai:tags flow mermaid use-case auth refresh-token -->
<!-- ai:audience developers ai-agents -->

# Fluxo: Refresh Token Use Case

Este arquivo documenta a rotação do refresh token, incluindo a detecção de reuso.

```mermaid
flowchart TD
    Start(["Início: RefreshTokenUseCase.execute(rawRefreshToken, metadata)"]) --> Find["Calcula o hash e busca em RefreshTokenRepository.findByToken"]

    Find --> CheckFound{"Token encontrado?"}
    CheckFound -- "Não" --> Err1["Log error + Throw UnauthorizedError"]
    CheckFound -- "Sim" --> CheckRevoked{"Token já revogado? (reuso)"}

    CheckRevoked -- "Sim" --> CheckTokenSession{"A sessão do token ainda está ativa? (logout, troca de senha, desativação e evicção revogam a sessão)"}
    CheckTokenSession -- "Não" --> Err2b["Log info + Throw UnauthorizedError, sem cascata"]
    CheckTokenSession -- "Sim, ou token legado sem sessão" --> RevokeAll["Blacklist do jti do token e dos currentJtis ativos, revoga todos os RefreshTokens e Sessions do usuário"] --> Err2["Log warn e error + Throw UnauthorizedError"]
    CheckRevoked -- "Não" --> CheckExpired{"Token expirado?"}

    CheckExpired -- "Sim" --> Err3["Log error + Throw UnauthorizedError"]
    CheckExpired -- "Não" --> FindUser["UserRepository.findWithRolesAndPermissions por id"]

    FindUser --> CheckUser{"Usuário existe?"}
    CheckUser -- "Não" --> Err4["Log error + Throw UnauthorizedError"]
    CheckUser -- "Sim" --> CheckStatus{"Status é ACTIVE?"}

    CheckStatus -- "Não" --> Err5["Log error + Throw ForbiddenError"]
    CheckStatus -- "Sim" --> CheckHasSession{"Token tem sessionId?"}

    CheckHasSession -- "Não (token legado)" --> CreateSession["Cria Session com o novo jti"] --> Issue
    CheckHasSession -- "Sim" --> CheckSession{"Session existe e está ativa?"}
    CheckSession -- "Não" --> Err6["Log error + Throw UnauthorizedError"]
    CheckSession -- "Sim" --> Issue["TokenIssuerService.issue: assina novo JWT e gera novo refresh token"]

    Issue --> Rotate{"RefreshTokenRepository.rotate revogou o antigo e gravou o novo?"}
    Rotate -- "Não (rotação concorrente)" --> Err7["Log warn e error + Throw UnauthorizedError"]
    Rotate -- "Sim" --> CheckExisting{"Session já existia?"}

    CheckExisting -- "Sim" --> UpdateSession["SessionRepository.updateActivity: currentJti, IP, user agent e expiresAt"] --> End
    CheckExisting -- "Não" --> End(["Fim: Retorna { accessToken, refreshToken, accessTokenExpiresAt, refreshTokenExpiresAt }"])
```

<!-- ai:doc-end id="docs.flow.refresh-token-use-case" -->
