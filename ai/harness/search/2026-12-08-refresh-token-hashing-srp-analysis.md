---
id: harness.search.refresh-token-hashing-srp-analysis
title: Análise Arquitetural (SRP/DDD) - Geração e Hash de Refresh Token na Application vs Repository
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
  - srp
  - ddd
  - refresh-token
  - hashing
created_at: 2026-12-08
updated_at: 2026-12-08
related:
  - path: ../../../src/auth/infrastructure/persistence/postgres/postgres-refresh-token.repository.ts
    label: Repositório de Refresh Token
    relation: references
  - path: ../../../src/auth/application/use-cases/login.use-case.ts
    label: LoginUseCase
    relation: references
  - path: ../../../src/users/application/use-cases/create-user.use-case.ts
    label: Referência de Hashing no Use Case (CreateUserUseCase)
    relation: references
---

<!-- ai:doc id="harness.search.refresh-token-hashing-srp-analysis" category="search" kind="context" status="active" -->
<!-- ai:tags auth solid srp ddd refresh-token hashing -->
<!-- ai:audience developers ai-agents -->

# Análise Arquitetural (SRP/DDD): Geração e Hash de Refresh Token

<!-- ai:section id="harness.search.refresh-token-hashing-srp-analysis.objective" category="search" tags="objective,srp" -->

## Objetivo da Busca
Avaliar se a geração do token opaco (`randomBytes`) e o cálculo do hash `SHA-256` devem sair do `PostgresRefreshTokenRepository` para a camada `application` (ex.: antes da chamada no `LoginUseCase`), deixando o repositório apenas com a responsabilidade de persistir.

<!-- ai:section id="harness.search.refresh-token-hashing-srp-analysis.files" category="search" tags="files,inspected" -->

## Arquivos Analisados
- `src/auth/infrastructure/persistence/postgres/postgres-refresh-token.repository.ts`
- `src/auth/application/use-cases/login.use-case.ts`
- `src/users/application/use-cases/create-user.use-case.ts`

<!-- ai:section id="harness.search.refresh-token-hashing-srp-analysis.findings" category="search" tags="findings,srp,ddd" -->

## Descobertas
1. **Aderência ao SRP e ao padrão do próprio repositório:** No `CreateUserUseCase`, o hashing de senha (`argon2.hash`) já acontece no Use Case antes de chamar `userRepository.create(user)` — o repositório apenas persiste.
2. **Desacoplamento de backends (Postgres vs Redis):** Tirar `randomBytes` e `sha256` do `PostgresRefreshTokenRepository` evita ter que duplicar lógica criptográfica em um futuro `RedisRefreshTokenRepository` e garante comportamento idêntico independente do banco.
3. **Reuso na T12 (`RefreshTokenUseCase`):** Como a T12 fará rotação de tokens (lookup por hash + criação de novo token), centralizar geração/hash na camada `application` (ou utilitário/serviço de domínio) é o momento ideal antes de implementar T10–T12.

<!-- ai:doc-end id="harness.search.refresh-token-hashing-srp-analysis" -->

---
**Solicitado por:** gustavo._henrique@hotmail.com
