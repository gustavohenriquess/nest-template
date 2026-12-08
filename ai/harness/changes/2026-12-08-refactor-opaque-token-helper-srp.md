---
id: harness.changes.refactor-opaque-token-helper-srp
title: Refatoração SRP - Extração de generateOpaqueToken e hashOpaqueToken para core/utils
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
  - srp
  - utils
  - refresh-token
  - hashing
created_at: 2026-12-08
updated_at: 2026-12-08
related:
  - path: ../search/2026-12-08-refresh-token-hashing-srp-analysis.md
    label: Análise SRP de Geração e Hash de Refresh Token
    relation: implements
  - path: ../../../.specs/features/auth-refresh-blacklist/design.md
    label: Design da Feature
    relation: references
---

<!-- ai:doc id="harness.changes.refactor-opaque-token-helper-srp" category="changes" kind="context" status="active" -->
<!-- ai:tags auth solid srp utils refresh-token hashing -->
<!-- ai:audience developers ai-agents -->

# Refatoração SRP: `opaque-token.helper.ts` em `src/core/utils/`

<!-- ai:section id="harness.changes.refactor-opaque-token-helper-srp.objective" category="changes" tags="objective,srp" -->

## Objetivo da Mudança
Aplicar o Princípio da Responsabilidade Única (SRP) extraindo a geração de tokens opacos (`randomBytes`) e o cálculo do hash `SHA-256` de `PostgresRefreshTokenRepository` para um helper reutilizável em `src/core/utils/opaque-token.helper.ts`, tornando o `RefreshTokenRepository` puramente responsável pela persistência e pronto para reuso na T12 (`RefreshTokenUseCase`) ou futura migração para Redis.

<!-- ai:section id="harness.changes.refactor-opaque-token-helper-srp.files" category="changes" tags="files,changed" -->

## Arquivos Modificados/Criados
- Criado: `src/core/utils/opaque-token.helper.ts` e `src/core/utils/opaque-token.helper.spec.ts`
- Modificado: `src/auth/domain/repositories/refresh-token.repository.ts`
- Modificado: `src/auth/infrastructure/persistence/postgres/postgres-refresh-token.repository.ts` e `postgres-refresh-token.repository.spec.ts`
- Modificado: `src/auth/application/use-cases/login.use-case.ts` e `login.use-case.spec.ts`
- Modificado: `.specs/features/auth-refresh-blacklist/design.md`

<!-- ai:section id="harness.changes.refactor-opaque-token-helper-srp.rationale" category="changes" tags="rationale,srp,reusability" -->

## Racional Técnico
1. **Função Unificada (`generateOpaqueToken`):** Gera o `rawToken` criptograficamente seguro e retorna `{ rawToken, tokenHash }` em uma única chamada.
2. **Lookup Determinístico (`hashOpaqueToken`):** Exportada para que fluxos futuros (T12 — `RefreshTokenUseCase`) calculem o `tokenHash` antes de consultar `findByToken(tokenHash)`.
3. **Repositório Passivo:** `PostgresRefreshTokenRepository` não importa mais `node:crypto`; apenas persiste e consulta o `tokenHash` recebido.
4. **Gates:** `npm run lint`, `npm run build` e `npm run test:cov` (83 suítes, 410 testes; `opaque-token.helper.ts` com 100% em todas as métricas) passaram com sucesso.

<!-- ai:doc-end id="harness.changes.refactor-opaque-token-helper-srp" -->

---
**Solicitado por:** gustavo._henrique@hotmail.com
