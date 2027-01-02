# Feature Flags Specification

## Problem Statement

O `nest-template` já entrega autenticação por senha, lockout (L1), reset de senha e verificação de e-mail (L2), login social OIDC (L3), política de senha com HIBP (L4), sessões multi-dispositivo, RBAC, cache, GCP, OTEL e Swagger, mas apenas parte dessas capacidades possui feature flag e todas são lidas somente no boot. Sem um contrato único de feature flags em runtime (persistidas no Postgres) separado das flags de infraestrutura (apenas `.env`), operadores não conseguem ligar ou desligar funcionalidades sem reiniciar o serviço, não há validação cruzada consistente contra combinações quebradas, e rotas desligadas ainda aparecem no Swagger ou ficam sem flag (caso de verificação de e-mail e Swagger).

## Goals

- [ ] Persistir todas as flags de funcionalidade no Postgres com seed inicial a partir do `.env` e alteração em tempo real via API administrativa (`GET /api/v1/feature-flags`, `PATCH /api/v1/feature-flags/:key`), sem restart.
- [ ] Manter flags de infraestrutura (`CACHE_ENABLED`, `PUBSUB_ENABLED`, `BIGQUERY_ENABLED`, `STORAGE_ENABLED`, `OTEL_ENABLED`) exclusivamente no `.env`, lidas apenas no boot e nunca expostas nem alteráveis pela API.
- [ ] Garantir validação estrita de booleanos no boot (`strictBooleanFromEnv`) e validação cruzada de conflitos tanto no boot quanto na API (`409 Conflict`), inclusive sob atualizações concorrentes.
- [ ] Fazer rotas desligadas responderem `404` (`routeNotFound`) sem efeitos colaterais e saírem/reaparecerem em tempo real no Swagger (`/docs` e `/docs-json`) e em `GET /api/v1/auth/providers`.
- [ ] Manter 100% de cobertura unitária no Vitest e cobertura E2E dos perfis principais, alternância em runtime e rejeições por conflito ou typo.

## Out of Scope

Explicitly excluded. Documented to prevent scope creep.

| Feature | Reason |
| --- | --- |
| Multi-tenant, flags por organização ou por usuário (rollout percentual / segmentação A/B) | Multi-tenant está pausado; fora do escopo desta feature. |
| Interface gráfica (painel web de administração de flags) | Fora do escopo; administração ocorre apenas via API REST. |
| Alterar flags de infraestrutura (`CACHE_ENABLED`, `PUBSUB_ENABLED`, `BIGQUERY_ENABLED`, `STORAGE_ENABLED`, `OTEL_ENABLED`) em tempo real sem restart | Exigem reinicialização de conexões, providers DI ou SDK OTel no boot. |
| Desligar gestão de sessões, papéis/permissões (`RolesModule`, `PermissionsModule`, `PolicyGuard`), `UsersModule`, `HealthModule`, `Throttler` ou a própria API de feature flags | Recursos base sempre ligados por decisão de produto (Q2). |
| Flags separadas para lockout (L1) ou reset de senha (L2) | Ambos acompanham `AUTH_PASSWORD_LOGIN_ENABLED` (Q2). |

---

## Must never

| # | Must never | Criterion |
| --- | --- | --- |
| N1 | Desligar uma flag nunca pode enfraquecer a autenticação ou autorização de outras rotas (sessões, papéis/permissões, `PolicyGuard`, `/users` e API de flags permanecem sempre protegidos). | FF-27 |
| N2 | Nenhuma rota desligada pode executar efeitos colaterais (consultas de negócio no DB, Argon2, envio de e-mail, emissão de token ou disparo de listener) antes de responder `404`. | FF-17, FF-18, FF-19 |
| N3 | Typo em qualquer variável `*_ENABLED` no `.env` nunca pode passar silenciosamente como `false` no boot, e valor ou chave inválida na API nunca pode ser aceita. | FF-02, FF-03, FF-10 |
| N4 | Nenhuma combinação inválida de flags pode subir silenciosamente no boot nem ser aceita via API (mesmo em requisições concorrentes). | FF-21, FF-22, FF-23, FF-24, FF-25, FF-26 |
| N5 | Flags de infraestrutura (`CACHE_ENABLED`, `PUBSUB_ENABLED`, `BIGQUERY_ENABLED`, `STORAGE_ENABLED`, `OTEL_ENABLED`) nunca podem vazar em endpoints públicos nem ser alteráveis via API. | FF-04, FF-10, FF-20 |

## External behavior

None - this feature relies only on Postgres, the optional existing Redis cache, and local `.env` configuration; it calls no third-party service.

## Assumptions & Open Questions

Every ambiguity is resolved or recorded here - nothing is left silently unclear.

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Quem pode ler e alterar flags pela API administrativa | Exigir `@Roles('ADMIN')` OU permissão explícita `feature-flags:read` (`GET`) / `feature-flags:write` (`PATCH`) via `PolicyGuard` (lógica OR). | Funciona de imediato para `ADMIN` e permite delegação granular futura sem mudar o contrato. | y - Q1 delegated |
| Tempo máximo de propagação em múltiplas instâncias | Até `5s` com `CACHE_ENABLED=true` (invalidação distribuída no Redis + TTL de segurança de `30s`) e até `30s` com `CACHE_ENABLED=false` (cache local curto ou leitura direta no Postgres), com efeito imediato na instância que processou o `PATCH`. | Equilibra consistência entre réplicas com baixo custo de leitura e degradação segura sem Redis. | y - Q1 delegated |
| Seed inicial a partir do `.env` em restarts posteriores | Na subida, inserir no Postgres apenas chaves ausentes usando o valor validado do `.env` (ou default do catálogo); chaves já persistidas no Postgres nunca são sobrescritas no restart. | Garante que o `.env` define o estado inicial e que alterações em runtime sobrevivem a deploys/restarts (Q1). | y - Q1 |
| Catálogo runtime de flags de SPECs paralelos | `AUTH_PUBLIC_SIGNUP_ENABLED` (default `false`) e `AUDIT_LOG_ENABLED` (default `true`) são declaradas no catálogo e nas regras cruzadas sob este mesmo contrato. | Alinhamento explícito com o SPEC `public-signup-email` e o SPEC de log de auditoria (Q2/Q4). | y - Q2 |

**Open questions:** none - all resolved or logged above.

## Answers

- Q1 (persistência e escopo de flags): "Híbrido Postgres/Runtime + .env de Infra: flags de funcionalidade persistidas no Postgres e alteráveis em tempo real por API administrativa (GET /api/v1/feature-flags, PATCH /api/v1/feature-flags/:key), sem reiniciar a aplicação; .env fornece o valor inicial (seed na primeira subida quando a chave ainda não existe no banco; restarts posteriores respeitam o valor gravado no Postgres). Flags de infraestrutura (CACHE_ENABLED, PUBSUB_ENABLED, BIGQUERY_ENABLED, STORAGE_ENABLED e OTEL_ENABLED) ficam apenas no .env, lidas somente no boot (não editáveis pela API nem expostas em rota pública). Validação estrita: typo em qualquer *_ENABLED no .env falha o boot (strictBooleanFromEnv, mantendo em OTEL_ENABLED o fallback por NODE_ENV apenas quando ausente/vazia, recusando typos quando preenchida); valor inválido ou chave desconhecida/de infra na API é recusado (400/404). Auditoria obrigatória: toda alteração de flag via API emite evento de domínio consumível pelo log de auditoria (ator, chave da flag, valor anterior, novo valor, correlationId). Delegado pelo dono/Zeus à Atena: autorização ADMIN ou feature-flags:read/write e propagação <= 5s com Redis / <= 30s sem Redis." - criteria FF-01, FF-02, FF-03, FF-04, FF-05, FF-06, FF-07, FF-08, FF-09, FF-10, FF-11, FF-12, FF-13, FF-14 / Assumptions
- Q2 (catálogo de flags vs sempre ligados): "Flags de funcionalidade (runtime no Postgres, inicializadas pelo .env): AUTH_PASSWORD_LOGIN_ENABLED (default true, cobre login por senha, lockout L1 e esqueci/reset de senha L2), AUTH_EMAIL_VERIFICATION_ENABLED (default true, cobre verify-email, verify-email/resend e UserCreatedListener; AUTH_REQUIRE_VERIFIED_EMAIL default false segue controlando enforcement no login), SWAGGER_ENABLED (default NODE_ENV !== production, controla /docs e /docs-json inclusive em tempo real), OIDC_GOOGLE_ENABLED, OIDC_GOOGLE_WORKSPACE_ENABLED, OIDC_APPLE_ENABLED, OIDC_MICROSOFT_ENABLED (default false), PASSWORD_BREACH_CHECK_ENABLED (default true), e alinhamento com SPECs paralelos AUTH_PUBLIC_SIGNUP_ENABLED (default false) e AUDIT_LOG_ENABLED (default true). Sempre ligados (SEM flag): gestão de sessões, roles/permissions/PolicyGuard, UsersModule, HealthModule, Throttler e a própria API de feature flags." - criteria FF-01, FF-15, FF-16, FF-17, FF-18, FF-19, FF-27 / Out of Scope
- Q3 (comportamento quando desligada): "Sim: flag desligada = rotas retornam HTTP 404 (routeNotFound), saem do documento Swagger (/docs) inclusive quando desligadas em tempo real (e reaparecem quando religadas em tempo real), e não executam efeitos colaterais (listeners, DB, Argon2, envio de e-mail, emissão de tokens). GET /api/v1/auth/providers reflete em tempo real as capacidades públicas de autenticação ativas e nunca expõe flags de infraestrutura." - criteria FF-17, FF-18, FF-19, FF-20, FF-28
- Q4 (validação cruzada boot e API): "Sim: combinação que quebra o sistema é recusada informando exatamente quais flags conflitam: no boot (.env / estado inicial) o app recusa subir; na API (PATCH /api/v1/feature-flags/:key) retorna HTTP 409 Conflict sem alterar o valor. Regras obrigatórias: (1) nenhum método de login ativo; (2) AUTH_PUBLIC_SIGNUP_ENABLED=true com AUTH_EMAIL_VERIFICATION_ENABLED=false; (3) AUTH_REQUIRE_VERIFIED_EMAIL=true com AUTH_EMAIL_VERIFICATION_ENABLED=false; (4) qualquer OIDC_<PROVIDER>_ENABLED=true sem credenciais/URLs obrigatórias no .env; (5) em NODE_ENV=production com MAIL_DRIVER=log, qualquer função que envia e-mail ligada (AUTH_PUBLIC_SIGNUP_ENABLED, AUTH_EMAIL_VERIFICATION_ENABLED ou AUTH_PASSWORD_LOGIN_ENABLED)." - criteria FF-21, FF-22, FF-23, FF-24, FF-25, FF-26
- Q5 (testes e invariantes): "Sim: unitário cobrindo cada flag ligada e desligada (mantendo 100% em statements, branches, functions e lines no Vitest) + E2E nos perfis principais (tudo ligado, perfil mínimo OIDC-only, alternância em runtime refletindo em 404 e Swagger, rejeições de boot/API por conflito ou typo). Invariantes N1 a N5." - criteria FF-27, FF-29, FF-30 / Must never

## Implicit-Requirement Dimensions

| Dimension | Resolution |
| --- | --- |
| Input validation & bounds | Strict boolean parsing (`strictBooleanFromEnv`) for all `*_ENABLED` env vars (FF-02, FF-03); API rejects non-boolean `enabled` payloads with `400` and unknown or infrastructure keys with `404` (FF-10). |
| Failure / partial-failure states | If Postgres update fails during `PATCH`, no audit event is emitted and no cache invalidation runs (FF-12). Invalid flag combinations fail boot cleanly or return `409 Conflict` without persisting partial state (FF-21..FF-25). |
| Idempotency / retry / duplicate handling | Repeating boot seed never overwrites already-persisted DB keys (FF-01). Repeating `PATCH` with the same boolean value succeeds idempotently returning the current state without creating a duplicate state-change audit event (FF-11). |
| Auth boundaries & rate limits | `GET /api/v1/feature-flags` requires `ADMIN` or `feature-flags:read`; `PATCH /api/v1/feature-flags/:key` requires `ADMIN` or `feature-flags:write` via `PolicyGuard` (FF-06, FF-07). Global `Throttler` remains active on flag API routes (FF-27). |
| Concurrency / ordering | Concurrent `PATCH` calls that could create an invalid combination (e.g., two admins simultaneously disabling the last two login methods) are serialized/validated atomically so at most one commits and the other receives `409 Conflict` (FF-26). |
| Data lifecycle / expiry | Runtime flag records persist indefinitely in Postgres (no TTL/expiry). Cache entries expire with a `30s` safety TTL when `CACHE_ENABLED=true` or local short TTL `<= 30s` when `CACHE_ENABLED=false` (FF-13, FF-14). |
| Observability | Every effective flag change emits a domain event carrying actor, flag key, previous value, new value, and `correlationId` for audit logging (FF-09). |
| External-dependency failure | When Redis is unavailable or `CACHE_ENABLED=false`, flag reads fall back safely to direct Postgres read or local cache (`<= 30s`) without breaking requests; `PATCH` still persists to Postgres and takes effect immediately on the handling instance (FF-14). |
| State-transition integrity | Every transition `(current state + requested change)` runs through the 5 cross-flag conflict rules before committing (FF-21..FF-26). |

---

## User Stories

### P1: Modelo híbrido, validação estrita no boot e seed inicial ⭐ MVP

**User Story**: As an operator, I want runtime feature flags seeded from `.env` into Postgres while keeping infrastructure flags strictly in `.env` with strict boolean validation, so that I can toggle features dynamically without risking silent typos or exposing infra controls.

**Why P1**: Fundação do contrato híbrido (Q1/Q2) exigido por todas as demais stories e pelas invariantes `N3` e `N5`.

**Acceptance Criteria** (each line is one EARS pattern, and starts with its requirement ID):

1. **FF-01** WHEN the application boots THEN the system SHALL seed into Postgres only the runtime feature flag keys absent from the database using their validated `.env` value (or catalog default), without overwriting keys already persisted in Postgres: `AUTH_PASSWORD_LOGIN_ENABLED` (`true`), `AUTH_EMAIL_VERIFICATION_ENABLED` (`true`), `SWAGGER_ENABLED` (`NODE_ENV !== 'production'`), `OIDC_GOOGLE_ENABLED` (`false`), `OIDC_GOOGLE_WORKSPACE_ENABLED` (`false`), `OIDC_APPLE_ENABLED` (`false`), `OIDC_MICROSOFT_ENABLED` (`false`), `PASSWORD_BREACH_CHECK_ENABLED` (`true`), `AUTH_PUBLIC_SIGNUP_ENABLED` (`false`), and `AUDIT_LOG_ENABLED` (`true`).
2. **FF-02** IF any `*_ENABLED` environment variable other than `OTEL_ENABLED` is set to a value other than `true` or `false` (case-insensitive, trimmed) THEN the system SHALL fail the boot with an explicit validation error naming the invalid variable (`strictBooleanFromEnv`).
3. **FF-03** IF `OTEL_ENABLED` is set to a non-empty value other than `true` or `false` (case-insensitive, trimmed) THEN the system SHALL fail the boot with an explicit validation error naming `OTEL_ENABLED`, while WHEN `OTEL_ENABLED` is unset or empty THEN the system SHALL default it to `true` only when `NODE_ENV=production` and `false` otherwise.
4. **FF-04** The system SHALL keep `CACHE_ENABLED`, `PUBSUB_ENABLED`, `BIGQUERY_ENABLED`, `STORAGE_ENABLED`, and `OTEL_ENABLED` strictly in `.env` (read only at boot), and SHALL never persist them as editable runtime flags, expose them on public routes, or accept updates to them via the API.

**Independent Test**: Subir o app com Postgres limpo e confirmar seed dos valores do `.env`; alterar uma flag no banco e reiniciar confirmando que o valor do banco vence; testar boot com `CACHE_ENABLED=yes`, `SWAGGER_ENABLED=1` e `OTEL_ENABLED=maybe` confirmando falha no boot.

---

### P1: API administrativa de feature flags, auditoria e propagação ⭐ MVP

**User Story**: As an administrator, I want to list and update runtime feature flags via REST API with authorization, strict validation, audit events, and bounded propagation across replicas, so that I can operate features safely in real time.

**Why P1**: Entrega o controle em runtime sem restart exigido por Q1, com segurança (`N1`, `N3`, `N5`) e auditabilidade.

**Acceptance Criteria**:

1. **FF-05** WHEN an authorized caller invokes `GET /api/v1/feature-flags` THEN the system SHALL return HTTP `200` with the list of all runtime feature flags, including each flag key, current boolean value, and last update timestamp, excluding all infrastructure flags.
2. **FF-06** IF an unauthenticated caller or a caller without role `ADMIN` and without permission `feature-flags:read` invokes `GET /api/v1/feature-flags` THEN the system SHALL refuse access with HTTP `401` (unauthenticated) or HTTP `403` (unauthorized).
3. **FF-07** IF an unauthenticated caller or a caller without role `ADMIN` and without permission `feature-flags:write` invokes `PATCH /api/v1/feature-flags/:key` THEN the system SHALL refuse access with HTTP `401` (unauthenticated) or HTTP `403` (unauthorized).
4. **FF-08** WHEN an authorized caller invokes `PATCH /api/v1/feature-flags/:key` with `{ "enabled": <boolean> }` for a valid runtime key passing all conflict checks THEN the system SHALL persist the new value in Postgres and return HTTP `200` with the updated flag record.
5. **FF-09** WHEN `PATCH /api/v1/feature-flags/:key` changes a flag value in Postgres THEN the system SHALL emit a domain event consumable by the audit log containing the actor ID, flag key, previous boolean value, new boolean value, and `correlationId`.
6. **FF-10** IF `PATCH /api/v1/feature-flags/:key` receives a non-boolean `enabled` value or malformed body THEN the system SHALL return HTTP `400` without changing state, and IF `:key` is unknown or refers to an infrastructure flag (`CACHE_ENABLED`, `PUBSUB_ENABLED`, `BIGQUERY_ENABLED`, `STORAGE_ENABLED`, `OTEL_ENABLED`) THEN the system SHALL return HTTP `404` without changing state.
7. **FF-11** WHEN `PATCH /api/v1/feature-flags/:key` receives the same boolean value already stored in Postgres THEN the system SHALL return HTTP `200` idempotently with the current flag record without emitting a state-change audit event.
8. **FF-12** IF persisting a flag change to Postgres fails during `PATCH /api/v1/feature-flags/:key` THEN the system SHALL return HTTP `500` without emitting an audit event or invalidating distributed cache.
9. **FF-13** WHILE `CACHE_ENABLED=true`, WHEN a flag value is updated via `PATCH /api/v1/feature-flags/:key` THEN the system SHALL invalidate the distributed cache in Redis (with a `30s` safety TTL) so the change takes effect immediately on the handling instance and propagates to all other instances within `5s`.
10. **FF-14** WHILE `CACHE_ENABLED=false` or Redis is unreachable, WHEN a flag value is read or updated THEN the system SHALL fall back to direct Postgres read or local short cache (TTL `<= 30s`) without failing requests, and the change SHALL take effect immediately on the handling instance and within `30s` on all other instances.

**Independent Test**: Chamar `GET` e `PATCH` como anônimo (`401`), usuário comum (`403`), `ADMIN` (`200`), usuário com `feature-flags:read`/`write` (`200`), payload inválido (`400`), chave desconhecida/infra (`404`), verificar evento de auditoria emitido e propagação entre duas instâncias.

---

### P1: Comportamento em runtime (404, sem efeitos colaterais, Swagger e `/auth/providers`) ⭐ MVP

**User Story**: As a security-conscious operator, I want disabled runtime flags to immediately hide routes from Swagger and `/auth/providers` and return `404` without executing side effects, so that disabled capabilities leave no active surface.

**Why P1**: Garante o comportamento exigido por Q2/Q3 e as invariantes `N2` e `N5`.

**Acceptance Criteria**:

1. **FF-15** WHERE `AUTH_PASSWORD_LOGIN_ENABLED` is `false` THEN the system SHALL return HTTP `404` (`routeNotFound`) for `POST /api/v1/auth/login`, `POST /api/v1/auth/forgot-password`, and `POST /api/v1/auth/reset-password`, disabling password login, login lockout (L1), and password reset (L2) together.
2. **FF-16** WHERE `AUTH_EMAIL_VERIFICATION_ENABLED` is `false` THEN the system SHALL return HTTP `404` (`routeNotFound`) for `POST /api/v1/auth/verify-email` and `POST /api/v1/auth/verify-email/resend`, and the `UserCreatedListener` SHALL skip issuing verification tokens and sending verification emails while `AUTH_REQUIRE_VERIFIED_EMAIL` continues to govern login enforcement independently.
3. **FF-17** WHERE any runtime feature flag controlling HTTP routes (`AUTH_PASSWORD_LOGIN_ENABLED`, `AUTH_EMAIL_VERIFICATION_ENABLED`, `OIDC_GOOGLE_ENABLED`, `OIDC_GOOGLE_WORKSPACE_ENABLED`, `OIDC_APPLE_ENABLED`, `OIDC_MICROSOFT_ENABLED`, or `AUTH_PUBLIC_SIGNUP_ENABLED`) is `false` THEN the system SHALL respond HTTP `404` (`routeNotFound`) before executing any business database query, Argon2 hash/verify, email dispatch, token issuance, or domain listener side effect.
4. **FF-18** WHERE `PASSWORD_BREACH_CHECK_ENABLED` is `false` THEN the system SHALL skip external HIBP checks in `PasswordPolicy` while preserving NIST length and email/name checks, and WHEN `PASSWORD_BREACH_CHECK_ENABLED` is toggled back to `true` in runtime THEN the system SHALL resume HIBP checks without restart.
5. **FF-19** WHERE `SWAGGER_ENABLED` is `false` THEN the system SHALL return HTTP `404` for `/docs` and `/docs-json`, and WHILE `SWAGGER_ENABLED` is `true` THEN the system SHALL serve OpenAPI documents dynamically excluding routes whose runtime feature flag is `false` and including them again when re-enabled in runtime without restart.
6. **FF-20** WHEN a client calls `GET /api/v1/auth/providers` THEN the system SHALL reflect in real time only the active public authentication capabilities from runtime state and SHALL never include infrastructure flags (`CACHE_ENABLED`, `PUBSUB_ENABLED`, `BIGQUERY_ENABLED`, `STORAGE_ENABLED`, `OTEL_ENABLED`).

**Independent Test**: Alternar cada flag via `PATCH` e validar `404` (com spies garantindo zero chamadas a DB de negócio, Argon2, `MAILER` e `TokenIssuer`), atualização imediata de `/docs-json` e `/api/v1/auth/providers`.

---

### P1: Validação cruzada de conflitos no boot e em runtime ⭐ MVP

**User Story**: As an operator, I want invalid flag combinations rejected both at boot and on runtime updates (including concurrent updates), naming the exact conflicting flags, so that the system never enters a broken state.

**Why P1**: Garante a invariante `N4` e os cinco conflitos obrigatórios de Q4.

**Acceptance Criteria**:

1. **FF-21** IF `AUTH_PASSWORD_LOGIN_ENABLED` and all `OIDC_*_ENABLED` flags are `false` THEN the system SHALL refuse to boot (when resulting from initial state) or return HTTP `409 Conflict` without modifying state (when triggered via `PATCH`), naming the conflicting login method flags.
2. **FF-22** IF `AUTH_PUBLIC_SIGNUP_ENABLED` is `true` while `AUTH_EMAIL_VERIFICATION_ENABLED` is `false` THEN the system SHALL refuse to boot or return HTTP `409 Conflict` without modifying state, naming `AUTH_PUBLIC_SIGNUP_ENABLED` and `AUTH_EMAIL_VERIFICATION_ENABLED`.
3. **FF-23** IF `AUTH_REQUIRE_VERIFIED_EMAIL` is `true` while `AUTH_EMAIL_VERIFICATION_ENABLED` is `false` THEN the system SHALL refuse to boot or return HTTP `409 Conflict` without modifying state, naming `AUTH_REQUIRE_VERIFIED_EMAIL` and `AUTH_EMAIL_VERIFICATION_ENABLED`.
4. **FF-24** IF any `OIDC_<PROVIDER>_ENABLED` flag is `true` without its required provider credentials and shared OIDC URLs configured in `.env` THEN the system SHALL refuse to boot or return HTTP `409 Conflict` without modifying state, naming the enabled flag and the missing `.env` variables.
5. **FF-25** WHILE `NODE_ENV=production` and `MAIL_DRIVER=log`, IF any email-sending flag (`AUTH_PUBLIC_SIGNUP_ENABLED`, `AUTH_EMAIL_VERIFICATION_ENABLED`, or `AUTH_PASSWORD_LOGIN_ENABLED`) is `true` THEN the system SHALL refuse to boot or return HTTP `409 Conflict` without modifying state, naming the conflicting flags and `MAIL_DRIVER=log`.
6. **FF-26** WHEN two concurrent `PATCH /api/v1/feature-flags/:key` requests attempt updates whose combined result would violate any rule in FF-21 through FF-25 (for example, simultaneously disabling the last two enabled login methods) THEN the system SHALL serialize or atomically validate the state transition so that at most one update commits and the conflicting update returns HTTP `409 Conflict` without corrupting state.

**Independent Test**: Testar cada uma das 5 combinações no boot (falha explícita) e via `PATCH` (`409` sem alterar banco); disparar dois `PATCH` simultâneos desligando `AUTH_PASSWORD_LOGIN_ENABLED` e o único `OIDC_*_ENABLED` ativo e confirmar exatamente um `200` e um `409`.

---

### P1: Proteção de módulos sempre ligados e cobertura de testes ⭐ MVP

**User Story**: As a platform maintainer, I want core security modules permanently enabled and full unit/E2E test coverage across feature flag profiles, so that turning off optional capabilities never weakens security or breaks regressions.

**Why P1**: Fecha as invariantes `N1` e os critérios de aceitação de testes de Q2 e Q5.

**Acceptance Criteria**:

1. **FF-27** The system SHALL keep session management (`GET/DELETE /api/v1/auth/sessions`, `POST /api/v1/auth/logout-all`, `POST /api/v1/auth/refresh`, `POST /api/v1/auth/logout`), roles and permissions (`RolesModule`, `PermissionsModule`, `PolicyGuard`), `UsersModule`, `HealthModule`, `Throttler`, and the feature flags API itself permanently enabled and protected regardless of any runtime feature flag value.
2. **FF-28** WHERE `AUTH_PUBLIC_SIGNUP_ENABLED` or `AUDIT_LOG_ENABLED` is evaluated THEN the system SHALL read and enforce it through the exact same runtime Postgres contract, cache/propagation rules, and conflict validations defined in FF-01 through FF-26.
3. **FF-29** The test suite SHALL include unit tests covering every runtime and infrastructure flag in both enabled and disabled states while maintaining `100%` coverage in statements, branches, functions, and lines in Vitest.
4. **FF-30** The E2E test suite SHALL verify the all-enabled profile, the minimal OIDC-only profile, runtime toggling reflected in `404` responses and Swagger (`/docs-json`), boot failure on typos, and boot/`409` API rejections on invalid flag combinations.

**Independent Test**: Executar `npm run test:cov` confirmando 100% em todas as métricas e executar os testes E2E cobrindo os perfis listados em FF-30.

---

## Sources

- Decisões do dono via Zeus (`msg_793a9775c646`, Q1–Q5) - modelo híbrido Postgres/runtime + `.env` de infra, catálogo, comportamento `404`/Swagger, validações cruzadas e invariantes `N1`–`N5`.
- Inventário somente leitura de `origin/develop` (`inventory-report.md`) - flags existentes, comportamento atual, `vitest.config.mts` (100% coverage), dependências reais e `AD-007`..`AD-012` em `.specs/STATE.md`.
- `.specs/features/auth-oidc-social-login/spec.md` - baseline existente para flags `OIDC_*_ENABLED` e `AUTH_PASSWORD_LOGIN_ENABLED` (`AD-010`).
