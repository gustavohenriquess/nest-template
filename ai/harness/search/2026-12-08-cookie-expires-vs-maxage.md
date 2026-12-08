---
id: harness.search.cookie-expires-vs-maxage
title: Análise - Uso de refreshTokenExpiresAt (expires) no Cookie vs maxAge Duplicado
kind: context
category: search
status: active
owner: product-engineering
audience:
  - developers
  - ai-agents
tags:
  - auth
  - cookies
  - express
  - refresh-token
  - dry
created_at: 2026-12-08
updated_at: 2026-12-08
related:
  - path: ../../../src/auth/application/use-cases/login.use-case.ts
    label: LoginUseCase
    relation: references
  - path: ../../../src/auth/interface/controllers/auth.controller.ts
    label: AuthController
    relation: references
---

<!-- ai:doc id="harness.search.cookie-expires-vs-maxage" category="search" kind="context" status="active" -->
<!-- ai:tags auth cookies express refresh-token dry -->
<!-- ai:audience developers ai-agents -->

# Análise: `expires: refreshTokenExpiresAt` vs `maxAge` Duplicado

<!-- ai:section id="harness.search.cookie-expires-vs-maxage.objective" category="search" tags="objective,cookies" -->

## Objetivo da Busca
Verificar se é possível reutilizar `refreshTokenExpiresAt` (`Date`) gerado no `LoginUseCase` diretamente nas opções do cookie `refreshToken` no `AuthController` em vez de manter uma constante duplicada `REFRESH_TOKEN_COOKIE_MAX_AGE_MS`.

<!-- ai:section id="harness.search.cookie-expires-vs-maxage.files" category="search" tags="files,inspected" -->

## Arquivos Analisados
- `src/auth/application/use-cases/login.use-case.ts`
- `src/auth/interface/controllers/auth.controller.ts`

<!-- ai:section id="harness.search.cookie-expires-vs-maxage.findings" category="search" tags="findings,express,ssot" -->

## Descobertas
1. **Compatibilidade com Express:** `res.cookie(name, val, options)` aceita `expires?: Date` nativamente (gera o atributo `Expires=` no header `Set-Cookie`), dispensando `maxAge` quando já se tem o `Date` exato.
2. **Single Source of Truth (`refreshToken`):** Retornar `refreshTokenExpiresAt` no `LoginUseCase` e usar `expires: result.refreshTokenExpiresAt` no `AuthController` elimina a duplicação da constante `7d` entre `application` e `interface` e garante sincronia exata entre o cookie e o registro no Postgres.
3. **Single Source of Truth (`accessToken`):** Como o `JwtService.sign(payload)` já embute a claim `exp` (em segundos) a partir de `signOptions.expiresIn` do `JwtModule`, é possível obter `accessTokenExpiresAt` via `jwtService.decode<{ exp?: number }>(accessToken)` (`new Date(decoded.exp * 1000)`) — ou centralizar o TTL em `ConfigService` (`env.schema.ts`). Assim, ambos os cookies (`accessToken` e `refreshToken`) usam `expires: Date` sem constantes mágicas no controller.

<!-- ai:doc-end id="harness.search.cookie-expires-vs-maxage" -->

---
**Solicitado por:** gustavo._henrique@hotmail.com
