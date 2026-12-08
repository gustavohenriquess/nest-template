---
id: harness.changes.segregate-cleanable-repository-isp
title: Segregação de Interface (ISP) — CleanableRepository para Limpeza de Tokens Expirados
kind: context
category: changes
status: active
owner: product-engineering
audience:
  - developers
  - ai-agents
tags:
  - auth
  - solid
  - isp
  - cleanable-repository
  - refactor
  - postgres
  - redis
created_at: 2026-12-08
updated_at: 2026-12-08
related:
  - path: ../search/2026-11-18-optional-token-cleanup-isp-design.md
    label: Análise de Segregação de Interface (ISP)
    relation: implements
  - path: ../search/2026-12-08-cleanable-repository-isp-option2.md
    label: Detalhamento da Opção 2 (CleanableRepository)
    relation: implements
  - path: ../../../.specs/STATE.md
    label: Decisão Arquitetural AD-002
    relation: references
---

<!-- ai:doc id="harness.changes.segregate-cleanable-repository-isp" category="changes" kind="context" status="active" -->
<!-- ai:tags auth solid isp cleanable-repository refactor postgres redis -->
<!-- ai:audience developers ai-agents -->

# Segregação de Interface (ISP) — `CleanableRepository`

<!-- ai:section id="harness.changes.segregate-cleanable-repository-isp.objective" category="changes" tags="objective,isp,solid" -->

## Objetivo da Mudança
Desacoplar a responsabilidade de limpeza manual de tokens expirados (`cleanupExpired()`) dos contratos de domínio `BlacklistRepository` e `RefreshTokenRepository`, aplicando o Princípio da Segregação de Interface (ISP - SOLID) para viabilizar futuras trocas de banco de dados (ex.: migração para Redis com TTL nativo) sem obrigar implementações com expiração automática a declarar métodos *no-op*.

<!-- ai:section id="harness.changes.segregate-cleanable-repository-isp.files" category="changes" tags="files,changed" -->

## Arquivos Modificados/Criados
- Criado: `src/auth/domain/repositories/cleanable.repository.ts`
- Modificado: `src/auth/domain/repositories/blacklist.repository.ts`
- Modificado: `src/auth/domain/repositories/refresh-token.repository.ts`
- Modificado: `src/auth/domain/repositories/index.ts`
- Modificado: `src/auth/infrastructure/persistence/postgres/postgres-blacklist.repository.ts`
- Modificado: `src/auth/infrastructure/persistence/postgres/postgres-blacklist.repository.spec.ts`
- Modificado: `src/auth/infrastructure/persistence/postgres/postgres-refresh-token.repository.ts`
- Modificado: `.specs/features/auth-refresh-blacklist/design.md`
- Modificado: `.specs/features/auth-refresh-blacklist/tasks.md`
- Modificado: `.specs/STATE.md`

<!-- ai:section id="harness.changes.segregate-cleanable-repository-isp.rationale" category="changes" tags="rationale,isp,di,nestjs" -->

## Racional Técnico
1. **Interface Segregada (`CleanableRepository`):** Criado o contrato `CleanableRepository` com método `cleanupExpired(): Promise<number>` e o token de injeção multi-provider `CLEANABLE_TOKEN_REPOSITORIES`.
2. **Contratos Principais Enxutos:** Removido `cleanupExpired()` de `BlacklistRepository` e `RefreshTokenRepository`, mantendo apenas operações essenciais ao negócio de autenticação.
3. **Implementação Apenas em Storages sem TTL Nativo:** `PostgresBlacklistRepository` e `PostgresRefreshTokenRepository` passaram a implementar `CleanableRepository` explicitamente; futuros `RedisBlacklistRepository` ou `RedisRefreshTokenRepository` implementam apenas os contratos principais.
4. **Preparação para T7 (`AuthCleanupService`):** Atualizados `design.md`, `tasks.md` e `STATE.md` (nova decisão `AD-002`) para que o `AuthCleanupService` injete `@Optional() @Inject(CLEANABLE_TOKEN_REPOSITORIES) cleanableRepositories: CleanableRepository[] = []`.

<!-- ai:doc-end id="harness.changes.segregate-cleanable-repository-isp" -->

---
**Solicitado por:** gustavo._henrique@hotmail.com
