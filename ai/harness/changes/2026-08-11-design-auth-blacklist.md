---
id: harness.changes.design-auth-blacklist
title: Desenho Arquitetural da Feature (TLC Design) - Auth Refresh Token and Blacklist
kind: context
category: changes
status: active
audience:
  - developers
  - ai-agents
tags:
  - design
  - auth
  - tlc
  - blacklist
  - refresh-token
  - prisma
related: 
  - path: ../../../.specs/features/auth-refresh-blacklist/design.md
    label: Design da Feature
    relation: implements
  - path: ../../../.specs/features/auth-refresh-blacklist/spec.md
    label: Especificação da Feature
    relation: extends
---

<!-- ai:doc id="harness.changes.design-auth-blacklist" category="changes" kind="context" status="active" -->
<!-- ai:tags design auth tlc blacklist refresh-token prisma -->

# Desenho Arquitetural (TLC Design): Auth Refresh Token and Blacklist

## Objetivo da Mudança
O usuário aprovou a Especificação (Specify Phase) e comandou o avanço para a fase de **Design**. O objetivo aqui foi traduzir o "O Quê" (Spec) no "Como" (Design), estruturando os componentes, repositórios, e a modelagem final do Prisma que suportará as tabelas de segurança.

## Arquivos Modificados/Criados
- Criado: `.specs/features/auth-refresh-blacklist/design.md`

## Racional Técnico
O documento de design (`design.md`) mapeou:
1. **Modelos de Banco de Dados**: Foi feito o desenho do Prisma Schema com três novos blocos: `RefreshToken`, `BlacklistedToken` e `LoginAudit`. Foram estrategicamente colocados os índices (`@@index`) vitais para o lookup ultra rápido do `jti` na Blacklist.
2. **Abstrações (SOLID)**: Todo repositório no Design foi dividido entre a Interface (`IDomainRepository`) e a Implementação (`PostgresRepository`), garantindo aderência à Injeção de Dependência definida no ADR 0007.
3. **Controladores e Eventos**: Projetou-se o uso do pacote `@nestjs/event-emitter` para não congelar o HTTP durante o Log Audit. Adicionalmente desenhou-se o controller dedicado e restrito (`AuthCleanupController`) que expõe a varredura e limpeza externa solicitada.
4. **Mitigação de Riscos**: O design registra preventivamente o alerta de `Connection Pool Exhaustion` na Blacklist, indicando configurações de timeout já discutidas como barreira de contenção.

---
**Solicitado por:** gustavo._henrique@hotmail.com
