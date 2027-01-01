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
    Start(["Início: LoginUseCase.execute(input, metadata)"]) --> FindUser["UserAuthReader.findForLogin por e-mail"]
    FindUser --> Exists{"Usuário existe?"}
    Exists -- "Não" --> AuditUnknown["Emite LoginAttemptedEvent FAILED (sem userId)"] --> Delay
    Exists -- "Sim" --> IsLocked{"LoginLockout.isLocked: lockedUntil no futuro?"}
    IsLocked -- "Sim" --> AuditLocked["Emite LoginAttemptedEvent LOCKED com userId"] --> Delay["PasswordHasher.runInQueue: na fila do argon2 (mesmo 503 se cheia), espera max(AUTH_LOGIN_REJECT_DELAY_MS, EMA do argon2) + até 10% (sem argon2)"] --> ErrDelay["Throw UnauthorizedError (mesma mensagem da senha errada)"]
    IsLocked -- "Não" --> Verify["PasswordHasher.verify (argon2 com o hash real; o tempo dentro do slot da fila entra na EMA do LoginRejectDelay)"]

    Verify --> CheckCredentials{"Senha confere?"}
    CheckCredentials -- "Não" --> CountFailure["LoginLockout.registerFailure: um UPDATE atômico em auth.users conta a falha; no limite grava lockedUntil (backoff dobrando até o máximo) e loga warn"] --> Audit1["Emite LoginAttemptedEvent FAILED"] --> Err1["Throw UnauthorizedError"]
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
    Issue --> Reset["LoginLockout.reset: zera failedLoginCount, firstFailedAt e lockedUntil"] --> Audit3["Emite LoginAttemptedEvent SUCCESS com jti"]
    Audit3 --> End(["Fim: Retorna { accessToken, refreshToken, accessTokenExpiresAt, refreshTokenExpiresAt }"])
```

<!-- ai:doc-end id="docs.flow.login-use-case" -->
