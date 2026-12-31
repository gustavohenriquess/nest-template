---
id: docs.flow.forgot-password-use-case
title: Forgot Password Use Case Flow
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

<!-- ai:doc id="docs.flow.forgot-password-use-case" category="flow" kind="documentation" status="active" -->
<!-- ai:tags flow mermaid use-case auth password-reset -->
<!-- ai:audience developers ai-agents -->

# Fluxo: Forgot Password Use Case

Pedido de link de reset (`POST /api/v1/auth/forgot-password`). A resposta é sempre `202` com a mesma mensagem, e o envio não é aguardado.

```mermaid
flowchart TD
    Start(["Início: ForgotPasswordUseCase.execute(email)"]) --> Find["UserAuthReader.findForLogin (ignora removidos)"]
    Find --> Exists{"Usuário encontrado?"}
    Exists -- "Não" --> End(["Fim: void (controller responde 202)"])
    Exists -- "Sim" --> Send["AccountEmailService.send(PASSWORD_RESET) sem await"] --> End
    Send -.-> Token["generateOpaqueToken: token cru + SHA-256"]
    Token -.-> Replace["AccountTokenRepository.replace: lock por usuário, lê o e-mail FOR SHARE, apaga os não usados do tipo e grava o hash com expiresAt = agora + AUTH_PASSWORD_RESET_TOKEN_TTL"]
    Replace -.-> Same{"E-mail do usuário ainda é o mesmo?"}
    Same -- "Não" --> Skip["Não grava nem envia; log info"]
    Same -- "Sim" --> Mail["MAILER.send com AUTH_PASSWORD_RESET_URL?token="]
    Mail -.-> Fail{"Falhou?"}
    Fail -- "Sim" --> Log["Log de erro com userId e tipo"]
```

<!-- ai:doc-end id="docs.flow.forgot-password-use-case" -->
