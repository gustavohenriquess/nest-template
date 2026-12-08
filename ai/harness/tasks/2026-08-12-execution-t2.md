---
id: harness.execution.t2
title: Implementação - T2 (Domain Interfaces)
kind: task
category: creation
status: active
audience:
  - developers
  - ai-agents
tags:
  - execute
  - domain
  - auth
related: 
  - path: ../../../.specs/features/auth-refresh-blacklist/tasks.md
    label: Tarefas da Feature
    relation: implements
---

<!-- ai:doc id="harness.execution.t2" category="creation" kind="task" status="active" -->
<!-- ai:tags execute domain auth -->

# Implementação: T2 (Create Domain Interfaces)

## Objetivo
Cumprir rigorosamente a etapa de **Execute** do *TLC Spec-Driven* para a Tarefa T2, garantindo as validações de gate e aderência aos princípios do projeto.

## Arquivos Modificados/Criados
- Criado: `src/auth/domain/entities/refresh-token.entity.ts`
- Criado: `src/auth/domain/entities/refresh-token.entity.spec.ts`
- Criado: `src/auth/domain/entities/login-audit.entity.ts`
- Criado: `src/auth/domain/entities/login-audit.entity.spec.ts`
- Criado: `src/auth/domain/entities/index.ts`
- Criado: `src/auth/domain/repositories/blacklist.repository.ts`
- Criado: `src/auth/domain/repositories/refresh-token.repository.ts`
- Criado: `src/auth/domain/repositories/login-audit.repository.ts`
- Criado: `src/auth/domain/repositories/index.ts`

## Racional Técnico
Inicialmente, as entidades foram criadas como classes puras anêmicas baseadas em arquivos legados (`user.entity.ts`). No entanto, através de code review (feedback), elas foram **refatoradas para seguir rigorosamente o padrão DDD** de herança da classe `Entity<Props>` e uso de `UniqueEntityId` (conforme `src/core/entities/entity.ts`).

Além disso, o gap no plano de tarefas foi corrigido: sendo entidades de domínio ricas (ex: `RefreshToken.isValid`), elas foram submetidas ao TDD, tendo testes unitários implementados e validados (`npm run test`) antes de sua nova implementação. 

As tipagens de `LoginAuditData` no repositório também foram atualizadas para refletir as `LoginAuditProps`.

---
**Solicitado por:** gustavo._henrique@hotmail.com
