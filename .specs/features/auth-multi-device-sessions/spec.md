# Multi-Device Sessions & Complete Device Logout Specification

**Status**: Approved
**Approved Date**: 2026-12-26
**Aligned with**: `origin/feat/ai` (pós-Onda 1 — PRs #172–#176)

## Problem Statement

O fluxo atual de autenticação suporta emissão de JWT com `jti`, rotação básica de `refresh_tokens`, blacklist de JWTs revogados e logout, porém ainda não separa o ciclo de vida da sessão/dispositivo do ciclo de vida das credenciais rotativas e deixa lacunas importantes:

1. Quando o cliente chama `POST /api/v1/auth/logout` omitindo o `refreshToken` (body/cookie), apenas o `accessToken` entra na blacklist, mantendo o refresh token daquele dispositivo ativo no banco; da mesma forma, quando apenas o `refreshToken` é enviado (ex.: `accessToken` expirado ou omitido), a sessão precisa ser encerrada por completo.
2. Não há uma entidade/tabela dedicada `auth.sessions` para representar dispositivos ativos de forma estável, desacoplada das rotações de `auth.refresh_tokens`, nem há um limite rígido configurável de dispositivos simultâneos (`AUTH_MAX_ACTIVE_SESSIONS`) ou endpoints para listar e revogar sessões remotamente.

## Goals

- [ ] Separar o modelo **Sessão/Dispositivo** (`auth.sessions` + `SessionRepository`) das **Credenciais Rotativas** (`auth.refresh_tokens` com FK `sessionId`), propagando `sid` (`= session.id`) no payload JWT e em `UserSession`.
- [ ] Impor limite rígido automático de dispositivos simultâneos via `AUTH_MAX_ACTIVE_SESSIONS` (padrão `5`), expulsando a(s) sessão(ões) mais antiga(s) (*LRU* por `lastUsedAt`) no login com blacklist imediata de seus JWTs ativos e revogação de seus refresh tokens.
- [ ] Garantir **logout completo do dispositivo** em `POST /api/v1/auth/logout`: omitir `accessToken` ou `refreshToken` deve revogar ambos (sessão + refresh tokens + JWT) para aquele dispositivo, sem derrubar outros dispositivos do usuário.
- [ ] Validar sessão ativa e atualizar atividade (`currentJti`, `ipAddress`, `userAgent`, `lastUsedAt`, `expiresAt`) *in-place* em `auth.sessions` durante o `POST /api/v1/auth/refresh`, aplicando revogação global com blacklist imediata de todos os `jti`s ativos em caso de detecção de reuso.
- [ ] Expor endpoints V1 de gerenciamento de sessões: listar dispositivos ativos (`GET /api/v1/auth/sessions`), revogar um dispositivo específico (`DELETE /api/v1/auth/sessions/:sessionId`) e encerrar todas as sessões com suporte a `exceptCurrent` (`POST /api/v1/auth/logout-all`).

## Out of Scope

Explicitly excluded. Documented to prevent scope creep.

| Feature | Reason |
| --- | --- |
| Notificações push/e-mail ou 2FA de "novo dispositivo conectado" | Escopo futuro de notificações/segurança fora desta entrega |
| Geolocalização de IP (`GeoIP`) ou parser externo pesado de `User-Agent` | Armazenamento bruto de `ipAddress`, `userAgent` e `deviceName` informado pelo cliente é suficiente |
| Bloqueio com erro `403`/`429` ao atingir `AUTH_MAX_ACTIVE_SESSIONS` em vez de expulsão LRU | Evita travar o usuário caso perca acesso a um dispositivo antigo; expulsão LRU + blacklist imediata mantém usabilidade e segurança |
| `activeOrganizationId?` em `auth.sessions` / `UserSession` | **NÃO entra nesta feature** — fica reservado para a migration futura de multi-tenant |

---

## Assumptions & Open Questions

Every ambiguity is resolved or recorded here — nothing is left silently unclear.

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Revogação no logout com omissão de um dos tokens | Omitir `accessToken` OU `refreshToken` revoga ambos (sessão, refresh tokens e JWT) daquele dispositivo sem afetar outros dispositivos | Decisão explícita #1 do usuário | y |
| Modelagem em grande escala | Tabela dedicada `auth.sessions` (`Session` / `SessionRepository`) ligada por FK `sessionId` em `auth.refresh_tokens`, implementando `CleanableRepository` | Decisão explícita do usuário ("o que é mais recomendado para grandes escalas?" → "sim, ajuste os arquivos para usar `auth.sessions` + `auth.refresh_tokens`") | y |
| Limite rígido automático de dispositivos simultâneos | Variável `AUTH_MAX_ACTIVE_SESSIONS` (`int >= 1`, default `5`) com expulsão LRU (`lastUsedAt` ascendente) no login + blacklist imediata dos `currentJti`s expulsos | Decisão explícita do usuário (`AUTH_MAX_ACTIVE_SESSIONS`); default `5` e política LRU escolhidos para não bloquear usuários legítimos | y |
| Rotação de refresh token e política de reuso | Validar sessão ativa, atualizar `auth.sessions` *in-place* preservando `deviceName`. Token **já revogado** (`isRevoked === true`) dispara revogação global (`sessions` + `refresh_tokens` + blacklist de todos `currentJti`s ativos). **Corrida concorrente** (perda no `rotate()` atômico com `count === 0`) retorna apenas `401` sem derrubar a sessão vencedora | Decisão explícita aprovada pelo dono (`AD-005`) | y |
| `activeOrganizationId?` | Não adicionado nesta feature; reservado para migration futura de multi-tenant | Decisão explícita aprovada pelo dono | y |
| Novas rotas multi-dispositivo na API V1 | `GET /api/v1/auth/sessions`, `DELETE /api/v1/auth/sessions/:sessionId`, `POST /api/v1/auth/logout-all` (`{ exceptCurrent? }`) | Decisão explícita #4 do usuário | y |
| Autenticação da rota `POST /api/v1/auth/logout` | Rota `@Public()`, aceitando Bearer/cookie JWT e/ou `refreshToken` (body/cookie); retorna `401` se nenhuma credencial válida for fornecida | Permite logout completo mesmo quando `accessToken` é omitido ou já expirou, sem abrir endpoint sem autenticação efetiva | y |
| Proteção cross-user no `logout` | Quando JWT e `refreshToken` forem enviados juntos, validar `storedToken.userId === user.sub` antes de revogar | Evita que um usuário autenticado revogue refresh token/sessão de outro usuário | y |

**Open questions:** none — all resolved or logged above.

---

## Implicit-Requirement Dimensions

| Dimension | Resolution |
| --- | --- |
| Input validation & bounds | `AUTH_MAX_ACTIVE_SESSIONS` validado em `env.schema.ts` (`z.coerce.number().int().min(1).default(5)`); `LoginDto.deviceName` validado via Zod (`trim`, `min(1)`, `max(100)`, opcional); `LogoutAllDto.exceptCurrent` boolean opcional com default `false`; `sessionId` validado contra posse do usuário. |
| Failure / partial-failure states | Token inexistente/revogado/expirado ou sessão revogada lançam `UnauthorizedError` (`401`); sessão inexistente ou de outro usuário lança `EntityNotFoundError` (`404`); usuário inativo no refresh lança `ForbiddenError` (`403`). |
| Idempotency / retry / duplicate handling | `BlacklistRepository.revoke` usa `upsert` e `revokeMany` usa `createMany(..., { skipDuplicates: true })`; `revoke`, `revokeBySessionId`, `revokeMany` e `revokeAllForUser` usam `updateMany` idempotentes. Logout autenticado com token já revogado retorna `204`. |
| Auth boundaries & rate limits | `GET /sessions`, `DELETE /sessions/:sessionId` e `POST /logout-all` protegidos pelo `JwtAuthGuard` global e escopados a `user.sub`. `POST /logout` exige pelo menos um JWT válido ou um `refreshToken` existente no banco, retornando `401` caso contrário. |
| Concurrency / ordering | Chamadas concorrentes simultâneas com token ainda válido são serializadas pelo `rotate()` atômico (PR #176): a requisição perdedora (`count === 0`) retorna apenas `401` **sem** derrubar a sessão vencedora (`AD-005`). Apenas reuso de token **já revogado** (`isRevoked === true`) dispara revogação global. `findActiveByUserId` ordena por `lastUsedAt desc` para expulsão LRU determinística dos mais antigos. |
| Data lifecycle / expiry | `PrismaSessionRepository` implementa `CleanableRepository` e integra `CLEANABLE_TOKEN_REPOSITORIES` no `AuthCleanupService` (`AD-002`), expurgando sessões com `expiresAt < NOW()` junto com `refresh_tokens` e `blacklisted_tokens`. |
| Observability | Logs estruturados via `PinoLogger` registrando `userId`, `sessionId`, `jti`, `tokenId`, contagem de sessões expulsas/revogadas em anomalias e limite de dispositivos, sem expor senhas, tokens brutos ou PII. |
| External-dependency failure | N/A because esta feature não adiciona integrações com APIs externas; eventuais falhas de Postgres propagam via `GlobalExceptionFilter`. |
| State-transition integrity | `Session` transiciona de ativa (`revokedAt = null && expiresAt > NOW()`) para revogada (`revokedAt = NOW()`) de forma irreversível; `RefreshToken` transiciona apenas de `isRevoked = false` para `true`. Refresh rejeita token se sua `Session` estiver revogada ou expirada. |

---

## User Stories

### P1: Multi-Device Sessions (`auth.sessions` + `auth.refresh_tokens`) & Refresh Continuity (`AUTH-MD-01`) ⭐ MVP

**User Story**: As a user logging in from multiple devices (web, mobile, tablet), I want each login to create a dedicated device session in `auth.sessions` linked to rotating `auth.refresh_tokens` so that device metadata stays isolated, stable across refreshes, and scalable.

**Why P1**: Separa o caminho quente (rotação de tokens) do caminho estável (sessões por dispositivo) e vincula JWTs (`sid`) às sessões.

**Acceptance Criteria**:

1. WHEN a user logs in via `POST /api/v1/auth/login` with optional `deviceName` (body) or `x-device-name` (header) THEN system SHALL create a `Session` in `auth.sessions` (`currentJti`, `deviceName`, `ipAddress`, `userAgent`, `lastUsedAt`, `expiresAt`), create a `RefreshToken` linked via `sessionId`, AND sign the JWT access token with claim `sid` equal to `session.id`.
2. WHEN the user logs in from a second device (within `AUTH_MAX_ACTIVE_SESSIONS`) THEN system SHALL create a second independent `Session` without revoking the first device's session.
3. WHEN a device rotates its refresh token via `POST /api/v1/auth/refresh` THEN system SHALL verify that the linked `Session` exists and is active, revoke the consumed `RefreshToken`, issue a new `RefreshToken` linked to the same `sessionId`, update `auth.sessions` *in-place* (`currentJti`, `ipAddress`, `userAgent`, `lastUsedAt`, `expiresAt`, preserving `deviceName`), and issue a new JWT containing the same `sid` and a new `jti`.
4. WHEN a client attempts to refresh a token whose `Session` was already revoked or expired THEN system SHALL return `401 Unauthorized`.
5. WHEN `JwtStrategy` validates a JWT containing `sid` THEN system SHALL populate `sid` on `UserSession` (`RequestContext.user` and `@CurrentUser()`).

**Independent Test**: Logar com o mesmo usuário em dois dispositivos, rotacionar o refresh token do Dispositivo A e confirmar que `auth.sessions` continua com 1 linha para A (atualizada com o novo `currentJti` e `lastUsedAt`), enquanto `auth.refresh_tokens` aponta via `sessionId` para a mesma sessão.

---

### P1: Complete Device Logout Regardless of Omitted Token (`AUTH-MD-02`) ⭐ MVP

**User Story**: As a user logging out from a device, I want both the access token and the refresh token/session for that device to be invalidated even if the client omits one of the tokens, without disconnecting my other devices.

**Why P1**: Corrige a falha funcional em que omitir `refreshToken` no logout deixava o dispositivo capaz de renovar tokens.

**Acceptance Criteria**:

1. WHEN a client calls `POST /api/v1/auth/logout` with a valid `accessToken` and **no** `refreshToken` THEN system SHALL add `user.jti` to the blacklist, revoke the `Session` (`user.sid` or fallback `revokeByCurrentJti(user.jti)`), revoke all `RefreshToken`s of that session (`revokeBySessionId` or fallback `revokeByJti`), clear auth cookies, and return `204 No Content`.
2. WHEN a client calls `POST /api/v1/auth/logout` with a valid `refreshToken` (body or cookie) and **no** `accessToken` THEN system SHALL revoke the linked `Session` (if present), revoke its `RefreshToken`s, add `storedToken.jti` (and `session.currentJti` if different) to the blacklist with 15m TTL, clear auth cookies, and return `204 No Content`.
3. WHEN a client calls `POST /api/v1/auth/logout` with both `accessToken` and `refreshToken` THEN system SHALL verify ownership (`storedToken.userId === user.sub`), blacklist `user.jti`, revoke the device `Session` and its `RefreshToken`s, clear auth cookies, and return `204 No Content`.
4. WHEN a client calls `POST /api/v1/auth/logout` with neither a valid non-blacklisted `accessToken` nor an existing `refreshToken` THEN system SHALL return `401 Unauthorized`.
5. WHEN Device A performs logout THEN Device B's `Session`, `accessToken`, and `refreshToken` SHALL remain active.

**Independent Test**: Efetuar login nos Dispositivos A e B; em A chamar `POST /api/v1/auth/logout` apenas com Bearer JWT (`{}`) e validar `401` em `/users` e `/auth/refresh` para A enquanto B segue retornando `200`; em B chamar `/logout` apenas com `{ refreshToken }` e confirmar `401` para ambos os tokens de B.

---

### P1: Global Session Revocation on Refresh Token Reuse (`AUTH-MD-03`) ⭐ MVP

**User Story**: As a security-conscious system owner, I want reuse of an already-revoked refresh token to immediately invalidate all sessions, refresh tokens, and active JWTs across all devices of the user so that stolen credentials cannot be exploited.

**Why P1**: Proteção Zero-Trust contra vazamento de refresh tokens em rotação.

**Acceptance Criteria**:

1. WHEN a token that is **already revoked** (`storedToken.isRevoked === true`) and whose session is still active (it was revoked by rotation; legacy tokens without a session count too) is presented to `POST /api/v1/auth/refresh` THEN system SHALL fetch all active sessions of `storedToken.userId`, immediately blacklist all active `currentJti`s plus `storedToken.jti` via `BlacklistRepository.revokeMany`, revoke all refresh tokens (`refreshTokenRepository.revokeAllForUser`) AND all sessions (`sessionRepository.revokeAllForUser`), log a structured warning without PII, and return `401 Unauthorized`.
1a. WHEN the revoked token belongs to a session that is already revoked (logout, password change, deactivation, eviction) THEN system SHALL return `401 Unauthorized` without revoking the other sessions: the family is already dead, and revoking everything would let whoever holds an old token log the user out of the sessions opened afterwards (debt 109 follow-up).
2. WHEN reuse is detected on Device A THEN both Device A and Device B SHALL immediately receive `401 Unauthorized` on subsequent protected API calls and refresh requests.
3. WHEN two concurrent requests present the same valid (`isRevoked === false`) refresh token simultaneously and one loses the atomic `rotate()` (`count === 0`) THEN system SHALL return `401 Unauthorized` for the losing request **without** revoking the winning session or other active devices (`AD-005`).

**Independent Test**: Logar nos Dispositivos A e B, rotacionar o refresh token de A e reenviar o refresh token antigo de A; verificar resposta `401` e que tanto os JWTs quanto os refresh tokens e sessões de A e B são revogados imediatamente.

---

### P2: Active Session Inspection & Remote Revocation (`AUTH-MD-04`)

**User Story**: As an authenticated user, I want to view all my active device sessions, revoke a specific device remotely, or log out from all devices (optionally keeping my current device) so that I have full control over my account sessions.

**Why P2**: Entrega visibilidade e controle remoto sobre os dispositivos conectados.

**Acceptance Criteria**:

1. WHEN an authenticated user calls `GET /api/v1/auth/sessions` THEN system SHALL return `200 OK` with the list of active sessions (`revokedAt === null && expiresAt > NOW()`) ordered by `lastUsedAt` descending, including `id`, `deviceName`, `ipAddress`, `userAgent`, `lastUsedAt`, `createdAt`, `expiresAt`, and `isCurrent` (`true` when `session.id === user.sid`).
2. WHEN an authenticated user calls `DELETE /api/v1/auth/sessions/:sessionId` for an active session owned by `user.sub` THEN system SHALL blacklist `session.currentJti` (15m TTL), revoke the `Session`, revoke its `RefreshToken`s (`revokeBySessionId`), clear cookies if `sessionId === user.sid`, and return `204 No Content`.
3. WHEN an authenticated user calls `DELETE /api/v1/auth/sessions/:sessionId` for a non-existent, revoked, expired, or another user's session THEN system SHALL return `404 Not Found`.
4. WHEN an authenticated user calls `POST /api/v1/auth/logout-all` with `{ exceptCurrent: false }` (or `{}`) THEN system SHALL blacklist all active `currentJti`s of `user.sub` (plus `user.jti` with `user.exp`), revoke all `Session`s and `RefreshToken`s of `user.sub`, clear cookies, and return `204 No Content`.
5. WHEN an authenticated user calls `POST /api/v1/auth/logout-all` with `{ exceptCurrent: true }` THEN system SHALL blacklist active `currentJti`s and revoke `Session`s/`RefreshToken`s for all sessions of `user.sub` except `user.sid`, keeping the current session active and cookies intact, and return `204 No Content`.

**Independent Test**: Logar nos Dispositivos A e B, listar via `GET /api/v1/auth/sessions`, revogar B via `DELETE /api/v1/auth/sessions/:idB` (`204`), confirmar `401` em B e `200` em A; testar `POST /api/v1/auth/logout-all` com `exceptCurrent: true` e `false`.

---

### P1: Automatic Concurrent Device Limit (`AUTH_MAX_ACTIVE_SESSIONS`) (`AUTH-MD-05`) ⭐ MVP

**User Story**: As a security architect, I want to enforce a configurable maximum number of simultaneous active device sessions per user (`AUTH_MAX_ACTIVE_SESSIONS`) so that accounts cannot accumulate unbounded active sessions.

**Why P1**: Controla escala de sessões por usuário e protege contra compartilhamento excessivo ou sessões órfãs esquecidas.

**Acceptance Criteria**:

1. WHEN `envSchema` validates environment variables THEN `AUTH_MAX_ACTIVE_SESSIONS` SHALL be parsed as an integer `>= 1` defaulting to `5`.
2. WHEN a user logs in via `POST /api/v1/auth/login` and already has `>= AUTH_MAX_ACTIVE_SESSIONS` active sessions THEN system SHALL evict the `activeSessions.length - AUTH_MAX_ACTIVE_SESSIONS + 1` least-recently-used (`lastUsedAt` ascending) active session(s) before creating the new session: blacklisting their `currentJti`s immediately via `BlacklistRepository.revokeMany` (15m TTL), revoking their `RefreshToken`s via `revokeBySessionIds`, marking those `Session`s revoked via `revokeMany`, and logging a structured info message without PII.
3. WHEN a user's oldest session is evicted due to `AUTH_MAX_ACTIVE_SESSIONS` THEN the evicted device SHALL receive `401 Unauthorized` on subsequent protected requests and refresh attempts, while the newly logged-in device and the remaining most recent devices SHALL stay active.

**Independent Test**: Com `AUTH_MAX_ACTIVE_SESSIONS` configurado (ex.: `2` no teste), logar nos Dispositivos 1, 2 e 3 sequencialmente; confirmar que `GET /api/v1/auth/sessions` retorna apenas os Dispositivos 2 e 3 (`2` sessões) e que o Dispositivo 1 passa a receber `401` imediatamente tanto em rota protegida quanto no refresh.

---

## Edge Cases

- WHEN `AUTH_MAX_ACTIVE_SESSIONS` is reduced via config (e.g., from `5` to `2`) while a user already has `4` active sessions THEN on the next login system SHALL evict `3` oldest sessions (`4 - 2 + 1`) so the user ends with exactly `2` active sessions.
- WHEN a user calls `POST /api/v1/auth/logout` sending an expired `accessToken` AND a valid `refreshToken` THEN system SHALL ignore the invalid JWT and still revoke the device completely using the `refreshToken`.
- WHEN a user calls `POST /api/v1/auth/logout` with a valid JWT of User A and a `refreshToken` belonging to User B THEN system SHALL NOT revoke User B's token/session (still revoking User A's current device session via `user.sid`/`user.jti`).
- WHEN a legacy `RefreshToken` (without `sessionId`) is rotated in `RefreshTokenUseCase` THEN system SHALL create a new `Session` and link the newly issued `RefreshToken` to it.
- WHEN a legacy JWT (without `sid` claim) calls `POST /api/v1/auth/logout` without `refreshToken` THEN system SHALL fall back to `sessionRepository.revokeByCurrentJti(user.jti)` and `refreshTokenRepository.revokeByJti(user.jti)`.
- WHEN `BlacklistRepository.revokeMany` receives duplicate `jti`s THEN persistence SHALL ignore duplicates idempotently via `skipDuplicates: true`.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| AUTH-MD-01 | P1: Multi-Device Sessions (`auth.sessions` + `auth.refresh_tokens`) & Refresh Continuity | Tasks | In Tasks |
| AUTH-MD-02 | P1: Complete Device Logout Regardless of Omitted Token | Tasks | In Tasks |
| AUTH-MD-03 | P1: Global Session Revocation on Refresh Token Reuse | Tasks | In Tasks |
| AUTH-MD-04 | P2: Active Session Inspection & Remote Revocation | Tasks | In Tasks |
| AUTH-MD-05 | P1: Automatic Concurrent Device Limit (`AUTH_MAX_ACTIVE_SESSIONS`) | Tasks | In Tasks |

**Coverage:** 5 total, 5 mapped to tasks, 0 unmapped ✅

---

## Success Criteria

- [ ] Tabelas separadas `auth.sessions` e `auth.refresh_tokens` (FK `sessionId`) implementadas com `SessionRepository` (`CleanableRepository`) e índices de alta performance.
- [ ] `AUTH_MAX_ACTIVE_SESSIONS` (default `5`) impõe limite rígido automático com expulsão LRU + blacklist imediata.
- [ ] `POST /api/v1/auth/logout` revoga 100% da sessão do dispositivo atual mesmo omitindo `accessToken` ou `refreshToken`, preservando outros dispositivos ativos.
- [ ] `GET /api/v1/auth/sessions`, `DELETE /api/v1/auth/sessions/:sessionId` e `POST /api/v1/auth/logout-all` funcionam fim-a-fim com controle de posse (`404` cross-user).
- [ ] Reuso de refresh token revogado bloqueia imediatamente sessões, JWTs e refresh tokens de todos os dispositivos do usuário em testes E2E.
- [ ] `npm run lint`, `npm run build`, `npm run test:cov` (`>= 87%` branches globais) e `npm run test:e2e` passam integralmente no Postgres e Redis reais.
