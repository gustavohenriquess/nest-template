---
id: harness.changes.tasks-auth-blacklist
title: Planejamento de Tarefas (TLC Tasks) - Auth Refresh Token and Blacklist
kind: context
category: changes
status: active
audience:
  - developers
  - ai-agents
tags:
  - tasks
  - auth
  - tlc
  - blacklist
  - refresh-token
related: 
  - path: ../../../.specs/features/auth-refresh-blacklist/tasks.md
    label: Tarefas da Feature
    relation: implements
  - path: ../../../.specs/features/auth-refresh-blacklist/design.md
    label: Design da Feature
    relation: extends
---

<!-- ai:doc id="harness.changes.tasks-auth-blacklist" category="changes" kind="context" status="active" -->
<!-- ai:tags tasks auth tlc blacklist refresh-token -->

# Planejamento de Tarefas (TLC Tasks): Auth Refresh Token and Blacklist

## Objetivo da Mudança
O usuário aprovou o Design da feature de segurança (Refresh Tokens, Blacklist e Audit) e comandou o avanço para a fase de **Tasks** do framework TLC. O objetivo é quebrar o design em passos granulares e atômicos, definindo dependências estritas para a implementação.

## Arquivos Modificados/Criados
- Criado: `.specs/features/auth-refresh-blacklist/tasks.md`

## Racional Técnico
As tarefas foram modeladas seguindo a matriz de dependências, garantindo que nenhum passo gere código solto sem testes e sem base sólida. 
O *Test Coverage Matrix* derivou do `jest` já presente no projeto (`package.json`), aplicando *Gate Checks* rigorosos.

O plano de execução ficou distribuído em 4 Fases:
- **Phase 1: Foundation (Database & Contracts)**: Ajustar Prisma e assinar as Interfaces SOLID.
- **Phase 2: Infrastructure (Repositories)**: Implementar as classes que batem no Postgres conectando no Prisma.
- **Phase 3: Application (Services & Events)**: Escutar os eventos assíncronos e fazer a classe base do Cronjob.
- **Phase 4: Integration (Controllers & Strategies)**: Atualizar o login, blindar o interceptador do JWT contra a blacklist e criar a rota HTTP de cleanup.

Cada task prevê a criação de testes `unit` (para repositórios e serviços) ou `e2e` (para controllers e estratégias) co-localizados no mesmo commit da implementação.

---
**Solicitado por:** gustavo._henrique@hotmail.com
