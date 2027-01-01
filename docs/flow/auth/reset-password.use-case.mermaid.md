---
id: docs.flow.reset-password-use-case
title: Reset Password Use Case Flow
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
  - password-reset
related:
  - path: ../../../.specs/features/auth-password-reset-email-verification/spec.md
    label: Spec de reset de senha e verificação de e-mail
    relation: implements
---

<!-- ai:doc id="docs.flow.reset-password-use-case" category="flow" kind="documentation" status="active" -->
<!-- ai:tags flow mermaid use-case auth password-reset -->
<!-- ai:audience developers ai-agents -->

# Fluxo: Reset Password Use Case

Troca de senha com o token do e-mail (`POST /api/v1/auth/reset-password`).

```mermaid
flowchart TD
    Start(["Início: ResetPasswordUseCase.execute(token, password)"]) --> Find["AccountTokenRepository.findActive(SHA-256, PASSWORD_RESET): não usado, não expirado e usuário não removido (sem gastar)"]
    Find --> Found{"Token ativo?"}
    Found -- "Não" --> Err(["BusinessRuleError: Invalid or expired token (400)"])
    Found -- "Sim" --> Policy["UserAccountWriter.hashNewPassword: PasswordPolicy.assertAcceptable(senha, { email, name })"]
    Policy -- "Recusada" --> PolicyErr(["400 da política ou 503 do HIBP fail-closed; token continua válido"])
    Policy -- "Aceita" --> Hash["PasswordHasher.hash na fila do argon2"]
    Hash -- "Fila cheia" --> Busy(["ServiceUnavailableError: 503 com Retry-After; token continua válido"])
    Hash -- "Hash pronto" --> Consume["AccountTokenRepository.consume: updateManyAndReturn atômico"]
    Consume --> Won{"Consumido por este pedido?"}
    Won -- "Não (outro reset venceu)" --> Err
    Won -- "Sim" --> Update["UserAccountWriter.resetPassword: UserRepository.update(password)"]
    Update --> Event["users.user.credentials-changed → LogoutAllUseCase (todas as sessões)"]
    Event --> Verify["UserRepository.markEmailVerified: emailVerifiedAt se nulo e PENDING → ACTIVE"]
    Verify --> Unlock["LoginLockout.reset: zera failedLoginCount, firstFailedAt e lockedUntil"]
    Unlock --> End(["Fim: void (204)"])
```

<!-- ai:doc-end id="docs.flow.reset-password-use-case" -->
