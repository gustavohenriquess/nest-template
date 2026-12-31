---
id: docs.flow.login-use-case
title: Login Use Case Flow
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
  - login
related:
  - path: ../../adr/0007-auth-refresh-token-and-blacklist.md
    label: Auth Refresh Token & Blacklist ADR
    relation: reference
---

<!-- ai:doc id="docs.flow.login-use-case" category="flow" kind="documentation" status="active" -->
<!-- ai:tags flow mermaid use-case auth login -->
<!-- ai:audience developers ai-agents -->

# Fluxo: Login Use Case

Este arquivo documenta o fluxo lógico executado durante a tentativa de login de um usuário na plataforma.

```mermaid
flowchart TD
    Start(["Início: LoginUseCase.execute(input, metadata)"]) --> FindUser["UserRepository.findWithRolesAndPermissions por e-mail"]
    FindUser --> Verify["PasswordHasher.verify (usa hash dummy se não houver usuário ou senha)"]

    Verify --> CheckCredentials{"Usuário existe e senha confere?"}
    CheckCredentials -- "Não" --> Audit1["Emite LoginAttemptedEvent FAILED"] --> Err1["Log error + Throw UnauthorizedError"]
    CheckCredentials -- "Sim" --> CheckStatus{"Status é ACTIVE?"}

    CheckStatus -- "Não" --> Audit2["Emite LoginAttemptedEvent FAILED"] --> Err2["Log error + Throw ForbiddenError"]
    CheckStatus -- "Sim" --> CheckVerified{"AUTH_REQUIRE_VERIFIED_EMAIL e emailVerifiedAt nulo?"}
    CheckVerified -- "Sim" --> Audit3["Emite LoginAttemptedEvent FAILED"] --> Err3["Throw ForbiddenError: Email not verified"]
    CheckVerified -- "Não" --> Lock["Gera jti; SessionRepository.createWithinLimit abre transação e pg_advisory_xact_lock(hashtext(userId)): logins do mesmo usuário rodam um por vez"]

    Lock --> ListSessions["Lista as sessões ativas do usuário (mais usadas primeiro)"]
    ListSessions --> CheckLimit{"Sessões ativas >= AUTH_MAX_ACTIVE_SESSIONS?"}
    CheckLimit -- "Sim" --> Evict["Remove as menos usadas: blacklist dos currentJtis e sid:, revoga RefreshTokens e Sessions"] --> CreateSession
    CheckLimit -- "Não" --> CreateSession["Cria Session (7 dias) e faz commit, liberando o lock"]

    CreateSession --> Issue["TokenIssuerService.issue: assina JWT (sub, email, jti, sid, roles, permissions) e persiste o hash do refresh token"]
    Issue --> Audit3["Emite LoginAttemptedEvent SUCCESS com jti"]
    Audit3 --> End(["Fim: Retorna { accessToken, refreshToken, accessTokenExpiresAt, refreshTokenExpiresAt }"])
```

<!-- ai:doc-end id="docs.flow.login-use-case" -->
