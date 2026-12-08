---
id: harness.changes.cookie-expires-from-usecase
title: Refatoração DRY - Uso de expires (accessTokenExpiresAt / refreshTokenExpiresAt) nos Cookies
kind: context
category: changes
status: active
owner: product-engineering
audience:
  - developers
  - ai-agents
tags:
  - auth
  - cookies
  - dry
  - login
  - controller
created_at: 2026-12-08
updated_at: 2026-12-08
related:
  - path: ../search/2026-12-08-cookie-expires-vs-maxage.md
    label: Análise de expires vs maxAge nos Cookies
    relation: implements
---

<!-- ai:doc id="harness.changes.cookie-expires-from-usecase" category="changes" kind="context" status="active" -->
<!-- ai:tags auth cookies dry login controller -->
<!-- ai:audience developers ai-agents -->

# Refatoração DRY: `expires` dos Cookies Derivado do `LoginUseCase`

<!-- ai:section id="harness.changes.cookie-expires-from-usecase.objective" category="changes" tags="objective,dry" -->

## Objetivo da Mudança
Eliminar constantes mágicas de TTL (`maxAge`) no `AuthController`, derivando `accessTokenExpiresAt` diretamente da claim `exp` do JWT assinado (`jwtService.decode`) e reutilizando `refreshTokenExpiresAt` já persistido no Postgres.

<!-- ai:section id="harness.changes.cookie-expires-from-usecase.files" category="changes" tags="files,changed" -->

## Arquivos Modificados
- `src/auth/application/use-cases/login.use-case.ts` e `login.use-case.spec.ts`
- `src/auth/interface/controllers/auth.controller.ts` e `auth.controller.spec.ts`

<!-- ai:section id="harness.changes.cookie-expires-from-usecase.rationale" category="changes" tags="rationale,ssot,cookies" -->

## Racional Técnico
1. `LoginUseCase` agora retorna `{ accessToken, refreshToken, accessTokenExpiresAt, refreshTokenExpiresAt }`, extraindo `accessTokenExpiresAt` de `jwtService.decode<{ exp?: number }>(accessToken)` (com fallback para `15m` se `exp` não estiver presente).
2. `AuthController.login` passa `expires: result.accessTokenExpiresAt` e `expires: result.refreshTokenExpiresAt` para `res.cookie(...)` e retorna apenas `{ accessToken, refreshToken }` no body JSON.
3. **Gates:** `npm run lint`, `npm run build`, `npm run test:cov` (83 suítes, 411 testes) e `npm run test:e2e` (6 suítes, 24 testes) passaram com sucesso.

<!-- ai:doc-end id="harness.changes.cookie-expires-from-usecase" -->

---
**Solicitado por:** gustavo._henrique@hotmail.com
