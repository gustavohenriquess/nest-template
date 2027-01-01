---
id: docs.flow.verify-email-use-case
title: Verify Email Use Case Flow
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

<!-- ai:doc id="docs.flow.verify-email-use-case" category="flow" kind="documentation" status="active" -->
<!-- ai:tags flow mermaid use-case auth email-verification -->
<!-- ai:audience developers ai-agents -->

# Fluxo: Verify Email Use Case

Verificação do e-mail com o token (`POST /api/v1/auth/verify-email`).

```mermaid
flowchart TD
    Start(["Início: VerifyEmailUseCase.execute(token)"]) --> Consume["AccountTokenRepository.consume(SHA-256, EMAIL_VERIFICATION)"]
    Consume --> Found{"Token consumido?"}
    Found -- "Não" --> Err(["BusinessRuleError: Invalid or expired token (400)"])
    Found -- "Sim" --> Verify["UserAccountWriter.markEmailVerified: emailVerifiedAt se nulo e PENDING → ACTIVE (INACTIVE continua)"]
    Verify --> End(["Fim: void (204)"])
```

<!-- ai:doc-end id="docs.flow.verify-email-use-case" -->
