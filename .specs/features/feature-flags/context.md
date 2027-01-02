# Feature Flags Context

**Gathered:** 2027-01-02
**Spec:** `.specs/features/feature-flags/spec.md`
**Status:** Ready for design

---

## Feature Boundary

Entregar um contrato híbrido de feature flags para as funcionalidades já existentes no `nest-template`:
- Flags de funcionalidade persistidas no Postgres, semeadas na primeira subida a partir do `.env` e alteráveis em tempo real via API administrativa (`GET /api/v1/feature-flags`, `PATCH /api/v1/feature-flags/:key`).
- Flags de infraestrutura (`CACHE_ENABLED`, `PUBSUB_ENABLED`, `BIGQUERY_ENABLED`, `STORAGE_ENABLED`, `OTEL_ENABLED`) restritas ao `.env`, lidas somente no boot.
- Validação estrita de booleanos no boot (`strictBooleanFromEnv`) e validação cruzada de conflitos no boot e em runtime (`409 Conflict`).
- Efeito imediato quando desligadas: `404` sem efeitos colaterais, ocultação dinâmica no Swagger (`/docs` e `/docs-json`) e atualização em tempo real em `GET /api/v1/auth/providers`.

---

## Implementation Decisions

### Persistência e modelo híbrido (Q1)

- Flags de funcionalidade vivem no Postgres e são alteradas via `GET /api/v1/feature-flags` e `PATCH /api/v1/feature-flags/:key` sem reiniciar a aplicação.
- O `.env` fornece o valor inicial (seed na primeira subida apenas quando a chave ainda não existe no banco). Restarts posteriores respeitam o valor gravado no Postgres.
- Flags de infraestrutura (`CACHE_ENABLED`, `PUBSUB_ENABLED`, `BIGQUERY_ENABLED`, `STORAGE_ENABLED`, `OTEL_ENABLED`) permanecem apenas no `.env`, fora do banco e fora da API.
- `strictBooleanFromEnv` vale para todas as `*_ENABLED` no `.env`; `OTEL_ENABLED` mantém fallback por `NODE_ENV` somente quando ausente/vazia, mas recusa typos quando preenchida.
- Toda alteração efetiva via API emite evento de domínio consumível pelo log de auditoria com ator, chave da flag, valor anterior, novo valor e `correlationId`.

### Catálogo de flags vs recursos sempre ligados (Q2)

- **Flags runtime (Postgres, seed via `.env`):**
  - `AUTH_PASSWORD_LOGIN_ENABLED` (default `true`): cobre login por senha, lockout (L1) e esqueci/reset de senha (L2).
  - `AUTH_EMAIL_VERIFICATION_ENABLED` (default `true`): cobre `verify-email`, `verify-email/resend` e o disparo automático no `UserCreatedListener`. (`AUTH_REQUIRE_VERIFIED_EMAIL`, default `false`, segue controlando enforcement no login.)
  - `SWAGGER_ENABLED` (default `NODE_ENV !== 'production'`): controla `/docs` e `/docs-json` em tempo real.
  - `OIDC_GOOGLE_ENABLED`, `OIDC_GOOGLE_WORKSPACE_ENABLED`, `OIDC_APPLE_ENABLED`, `OIDC_MICROSOFT_ENABLED` (default `false`).
  - `PASSWORD_BREACH_CHECK_ENABLED` (default `true`): checagem HIBP.
  - Alinhamento com SPECs paralelos: `AUTH_PUBLIC_SIGNUP_ENABLED` (default `false`, SPEC `public-signup-email`) e `AUDIT_LOG_ENABLED` (default `true`, SPEC de log de auditoria).
- **Sempre ligados (sem flag):** gestão de sessões, `RolesModule`, `PermissionsModule`, `PolicyGuard`, `UsersModule`, `HealthModule`, `Throttler` e a própria API de feature flags.

### Comportamento quando desligada (Q3)

- Rotas desligadas respondem HTTP `404` (`routeNotFound`), sem executar efeitos colaterais (DB de negócio, Argon2, envio de e-mail, emissão de tokens, listeners).
- Documento OpenAPI (`/docs` e `/docs-json`) omite rotas desligadas em tempo real e volta a exibi-las quando religadas.
- `GET /api/v1/auth/providers` reflete em tempo real apenas capacidades públicas de autenticação e nunca expõe flags de infraestrutura.

### Validação cruzada no boot e na API (Q4)

- Combinações inválidas impedem o boot e retornam `409 Conflict` no `PATCH`, nomeando as flags conflitantes e sem alterar estado (incluindo proteção contra corrida em `PATCH` concorrentes):
  1. Nenhum método de login ativo (`AUTH_PASSWORD_LOGIN_ENABLED` e todos os `OIDC_*_ENABLED` desligados).
  2. `AUTH_PUBLIC_SIGNUP_ENABLED=true` com `AUTH_EMAIL_VERIFICATION_ENABLED=false`.
  3. `AUTH_REQUIRE_VERIFIED_EMAIL=true` com `AUTH_EMAIL_VERIFICATION_ENABLED=false`.
  4. Qualquer `OIDC_<PROVIDER>_ENABLED=true` sem credenciais/URLs obrigatórias no `.env`.
  5. Em `NODE_ENV=production` com `MAIL_DRIVER=log`: qualquer função que envia e-mail ligada (`AUTH_PUBLIC_SIGNUP_ENABLED`, `AUTH_EMAIL_VERIFICATION_ENABLED` ou `AUTH_PASSWORD_LOGIN_ENABLED`).

### Estratégia de testes (Q5)

- Unitários cobrindo cada flag ligada e desligada mantendo 100% em statements, branches, functions e lines no Vitest.
- E2E cobrindo perfil tudo ligado, perfil mínimo OIDC-only, alternância em runtime refletindo em `404` e Swagger, e rejeições no boot/API por conflito ou typo.

### Agent's Discretion

Delegado pelo dono/Zeus em Q1 (registrado também em `spec.md` → `Assumptions & Open Questions`):
- **Autorização da API de flags:** `@Roles('ADMIN')` OU permissão explícita `feature-flags:read` / `feature-flags:write` via `PolicyGuard` (lógica OR).
- **Propagação entre réplicas:** até `5s` com `CACHE_ENABLED=true` (invalidação distribuída no Redis + TTL de segurança de `30s`) e até `30s` com `CACHE_ENABLED=false` (cache local curto ou leitura direta no Postgres), com efeito imediato na instância que processou o `PATCH`.

### Declined / Undiscussed Gray Areas → Assumptions

Nenhuma área pendente; todos os itens abertos foram respondidos em Q1–Q5 ou delegados em Q1 e registrados em `spec.md` → `Assumptions & Open Questions`.

---

## Specific References

- Alinhamento com os SPECs paralelos `public-signup-email` (`AUTH_PUBLIC_SIGNUP_ENABLED`, `MAIL_DRIVER=log` em produção) e log de auditoria (`AUDIT_LOG_ENABLED`, evento de mudança de flag).
- Convenção atual de resposta `routeNotFound` (`404 Cannot <METHOD> <URL>`) em `src/auth/interface/route-not-found.ts`.
- Convenção atual de validação estrita `strictBooleanFromEnv` em `src/core/config/env.schema.ts`.

---

## Deferred Ideas

- Flags por tenant, organização ou usuário (rollout percentual / A/B testing) — depende do retorno da trilha multi-tenant.
- Painel web administrativo para gerenciamento de feature flags.
- Alteração em tempo real de flags de infraestrutura sem restart.
