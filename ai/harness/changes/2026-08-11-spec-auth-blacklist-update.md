---
id: harness.changes.spec-auth-blacklist-update
title: Atualização da Especificação - Rota HTTP para Cronjob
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
  - cronjob
related: 
  - path: ../../../.specs/features/auth-refresh-blacklist/spec.md
    label: Especificação da Feature
    relation: modifies
---

<!-- ai:doc id="harness.changes.spec-auth-blacklist-update" category="changes" kind="context" status="active" -->
<!-- ai:tags spec auth tlc cronjob -->

# Atualização da Especificação: Rota HTTP para Cronjob

## Objetivo da Mudança
A pedido do usuário, a especificação da feature de *Auth Refresh Token and Blacklist* foi atualizada para suportar gatilhos externos no serviço de limpeza.

## Arquivos Modificados/Criados
- Modificado: `.specs/features/auth-refresh-blacklist/spec.md`

## Racional Técnico
Em infraestruturas maiores, depender unicamente do `@nestjs/schedule` embutido pode gerar problemas de concorrência ou dificultar a governança (ex: múltiplas réplicas do pod tentando rodar o cron ao mesmo tempo). 
O usuário pontuou que, mantendo o NestJS Schedule ativado, devemos *também* expor uma rota HTTP dedicada (`/auth/cleanup`). Essa rota permite que infraestruturas externas (como K8s CronJob, AWS EventBridge ou Google Cloud Scheduler) chamem o processo de forma centralizada e idempotente.

A seção de *Assumptions* e os Critérios de Aceite da P3 foram atualizados para prever essa flexibilidade.

---
**Solicitado por:** gustavo._henrique@hotmail.com
