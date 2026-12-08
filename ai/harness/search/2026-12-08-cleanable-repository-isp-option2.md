---
id: harness.search.cleanable-repository-isp-option2
title: Detalhamento em Markdown da Opção 2 - CleanableRepository (ISP)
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
  - cleanable-repository
  - markdown
created_at: 2026-12-08
updated_at: 2026-12-08
related:
  - path: ./2026-11-18-optional-token-cleanup-isp-design.md
    label: Análise de Segregação de Interface (ISP)
    relation: extends
---

<!-- ai:doc id="harness.search.cleanable-repository-isp-option2" category="search" kind="context" status="active" -->
<!-- ai:tags auth solid isp cleanable-repository markdown -->
<!-- ai:audience developers ai-agents -->

# Detalhamento em Markdown da Opção 2 - CleanableRepository (ISP)

<!-- ai:section id="harness.search.cleanable-repository-isp-option2.objective" category="search" tags="objective,isp" -->

## Objetivo da Busca
Fornecer ao usuário a documentação completa em formato Markdown da **Opção 2 (Interface segregada `CleanableRepository` — ISP 100% puro)** para segregação da rotina de limpeza de tokens expirados em `src/auth/`.

<!-- ai:section id="harness.search.cleanable-repository-isp-option2.files" category="search" tags="files,inspected" -->

## Arquivos Analisados
- `src/auth/domain/repositories/blacklist.repository.ts`
- `src/auth/domain/repositories/refresh-token.repository.ts`
- `src/auth/infrastructure/persistence/postgres/postgres-blacklist.repository.ts`
- `src/auth/auth.module.ts`

<!-- ai:section id="harness.search.cleanable-repository-isp-option2.findings" category="search" tags="findings,isp,solid" -->

## Descobertas
Documentado o desenho completo com contratos separados (`BlacklistRepository`, `RefreshTokenRepository`, `CleanableRepository`), token de injeção multi-provider (`CLEANABLE_TOKEN_REPOSITORIES`), implementação no Postgres vs Redis, uso de `@Optional()` no `AuthCleanupService` e configuração opcional no `AuthFeatureModule`.

<!-- ai:doc-end id="harness.search.cleanable-repository-isp-option2" -->

---
**Solicitado por:** gustavo._henrique@hotmail.com
