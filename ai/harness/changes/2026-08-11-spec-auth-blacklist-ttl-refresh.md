---
id: harness.changes.spec-auth-blacklist-ttl-refresh
title: Atualização da Especificação - TTL do JWT e Rota de Refresh
kind: context
category: changes
status: active
audience:
  - developers
  - ai-agents
tags:
  - spec
  - auth
  - tlc
  - jwt
  - refresh
related: 
  - path: ../../../.specs/features/auth-refresh-blacklist/spec.md
    label: Especificação da Feature
    relation: modifies
---

<!-- ai:doc id="harness.changes.spec-auth-blacklist-ttl-refresh" category="changes" kind="context" status="active" -->
<!-- ai:tags spec auth tlc jwt refresh -->

# Atualização da Especificação: Redução do TTL e Rota de Refresh

## Objetivo da Mudança
O usuário solicitou o ajuste da validade (TTL) do Access Token (JWT) e a inclusão explícita da rota HTTP de renovação do token na especificação técnica (TLC Specify).

## Arquivos Modificados/Criados
- Modificado: `.specs/features/auth-refresh-blacklist/spec.md`

## Racional Técnico
O sentido principal de se ter um `Refresh Token` e uma infraestrutura robusta de `Blacklist` é permitir que o `Access Token` principal (o JWT que não checa o banco a cada request) tenha vida extremamente curta. Caso contrário, um vazamento do JWT daria acesso por muito tempo.
Para refletir isso na arquitetura da aplicação:
1. Atualizamos as *Assumptions* da especificação, determinando que o TTL do JWT será reduzido drasticamente (de 1 dia para 15 minutos). O Refresh Token ganha o prazo estendido (ex: 7 dias) e passa por checagem no banco.
2. Alteramos a *User Story P1 (MVP)* para especificar concretamente o *endpoint* `POST /auth/refresh` onde o frontend fará o envio do Refresh Token quando notar que o Access Token expirou.

---
**Solicitado por:** gustavo._henrique@hotmail.com
