---
id: docs.flow.resend-email-verification-use-case
title: Resend Email Verification Use Case Flow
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
  - email-verification
related:
  - path: ../../../.specs/features/auth-password-reset-email-verification/spec.md
    label: Spec de reset de senha e verificação de e-mail
    relation: implements
---

<!-- ai:doc id="docs.flow.resend-email-verification-use-case" category="flow" kind="documentation" status="active" -->
<!-- ai:tags flow mermaid use-case auth email-verification -->
<!-- ai:audience developers ai-agents -->

# Fluxo: Resend Email Verification Use Case

Reenvio do link de verificação (`POST /api/v1/auth/verify-email/resend`). Também roda na criação do usuário: `CreateUserUseCase` emite `users.user.created` e o `UserCreatedListener` chama `AccountEmailService.send(EMAIL_VERIFICATION)`.

```mermaid
flowchart TD
    Start(["Início: ResendEmailVerificationUseCase.execute(email)"]) --> Find["UserAuthReader.findForLogin"]
    Find --> Check{"Usuário encontrado e emailVerifiedAt nulo?"}
    Check -- "Não" --> End(["Fim: void (controller responde 202)"])
    Check -- "Sim" --> Send["AccountEmailService.send(EMAIL_VERIFICATION) sem await: token com AUTH_EMAIL_VERIFICATION_TOKEN_TTL e link AUTH_EMAIL_VERIFICATION_URL?token="] --> End
```

<!-- ai:doc-end id="docs.flow.resend-email-verification-use-case" -->
