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
    Start(["Início: ResetPasswordUseCase.execute(token, password)"]) --> Consume["AccountTokenRepository.consume(SHA-256, PASSWORD_RESET): updateManyAndReturn onde não usado, não expirado e usuário não removido"]
    Consume --> Found{"Token consumido?"}
    Found -- "Não" --> Err(["BusinessRuleError: Invalid or expired token (400)"])
    Found -- "Sim" --> Update["UserAccountWriter.resetPassword → UpdateUserUseCase (argon2)"]
    Update --> Event["users.user.credentials-changed → LogoutAllUseCase (todas as sessões)"]
    Event --> Verify["UserRepository.markEmailVerified: emailVerifiedAt se nulo e PENDING → ACTIVE"]
    Verify --> End(["Fim: void (204)"])
```

<!-- ai:doc-end id="docs.flow.reset-password-use-case" -->
