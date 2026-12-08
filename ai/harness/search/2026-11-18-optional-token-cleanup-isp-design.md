---
id: harness.search.optional-token-cleanup-isp-design
title: Análise de Segregação de Interface (ISP) e Opcionalidade do Cleanup de Tokens
kind: context
category: search
status: active
owner: product-engineering
audience:
  - developers
  - ai-agents
tags:
  - auth
  - solid
  - isp
  - redis
  - postgres
  - cleanup
created_at: 2026-11-18
updated_at: 2026-11-18
related:
  - path: ./2026-11-16-auth-refresh-blacklist-spec-analysis.md
    label: Análise da Spec Auth Refresh Token & Blacklist
    relation: extends
  - path: ../../../.specs/features/auth-refresh-blacklist/design.md
    label: Design Arquitetural da Feature
    relation: references
---

<!-- ai:doc id="harness.search.optional-token-cleanup-isp-design" category="search" kind="context" status="active" -->
<!-- ai:tags auth solid isp redis postgres cleanup -->
<!-- ai:audience developers ai-agents -->

# Análise de Segregação de Interface (ISP) e Opcionalidade do Cleanup de Tokens

<!-- ai:section id="harness.search.optional-token-cleanup-isp-design.objective" category="search" tags="objective,isp,solid" -->

## Objetivo da Busca
Avaliar como tornar a rotina/contrato de limpeza de tokens expirados (`cleanupExpired` / `AuthCleanupService`) opcional aplicando o Princípio da Segregação de Interface (ISP - SOLID), de forma que apenas armazenamentos sem TTL nativo (como Postgres) precisem implementá-la, enquanto armazenamentos com TTL nativo (como Redis) fiquem isentos.

<!-- ai:section id="harness.search.optional-token-cleanup-isp-design.files" category="search" tags="files,inspected" -->

## Arquivos Analisados
- `src/auth/domain/repositories/blacklist.repository.ts`
- `src/auth/domain/repositories/refresh-token.repository.ts`
- `src/auth/infrastructure/persistence/postgres/postgres-blacklist.repository.ts`
- `.specs/features/auth-refresh-blacklist/design.md`
- `.specs/features/auth-refresh-blacklist/tasks.md`

<!-- ai:section id="harness.search.optional-token-cleanup-isp-design.findings" category="search" tags="findings,isp,optional" -->

## Descobertas

### 1. Como tornar a limpeza opcional seguindo o ISP (SOLID)
Existem duas abordagens complementares e compatíveis com o NestJS e com a spec em andamento:

1. **Segregação de Interface (`CleanableRepository`) ou Método Opcional no Contrato:**
   - **Opção A (ISP puro — Interface Segregada):** Extrair `cleanupExpired(): Promise<number>` de `BlacklistRepository` e `RefreshTokenRepository` para uma interface separada `CleanableRepository` (ou `ExpiredTokenCleaner`). Assim, `PostgresBlacklistRepository implements BlacklistRepository, CleanableRepository`, enquanto um futuro `RedisBlacklistRepository implements BlacklistRepository` não precisa implementar nada de limpeza.
   - **Opção B (Método Opcional em TypeScript):** Declarar `cleanupExpired?(): Promise<number>` nas interfaces `BlacklistRepository` e `RefreshTokenRepository`. Quem precisa (Postgres) implementa; quem tem TTL nativo (Redis) omite o método, e o `AuthCleanupService` executa via optional chaining (`await this.blacklistRepo.cleanupExpired?.()`).

2. **Opcionalidade do próprio `AuthCleanupService` / Cronjob no NestJS (`@Optional()`):**
   - Se ambos os repositórios migrarem para Redis no futuro, o próprio `AuthCleanupService` (T7) e o `AuthCleanupController` (T8) podem deixar de ser registrados no `AuthFeatureModule` (ou o serviço pode injetar os repositórios de limpeza com `@Optional()`), desativando o Cronjob sem afetar nenhum Use Case de autenticação (`LoginUseCase`, `RefreshTokenUseCase`, `LogoutUseCase`).

<!-- ai:doc-end id="harness.search.optional-token-cleanup-isp-design" -->

---
**Solicitado por:** gustavo._henrique@hotmail.com
