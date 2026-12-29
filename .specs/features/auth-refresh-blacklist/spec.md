# Auth Refresh Token and Blacklist Specification

## Problem Statement
O sistema de autenticação via JWT atual é estritamente stateless, impossibilitando a revogação de acessos em tempo real (ex: caso de vazamento de credenciais ou logout forçado). Além disso, não possui rastreamento das sessões ativas (auditoria) nem controle de Refresh Tokens para manter usuários logados com segurança sem estender o TTL do JWT principal indefinidamente.

## Goals
- [ ] Implementar gestão de Refresh Tokens no Postgres abstraída via SOLID.
- [ ] Implementar Blacklist de JWTs baseada em JTI no Postgres abstraída via SOLID.
- [ ] Implementar Auditoria de Login baseada em Eventos de Domínio.
- [ ] Garantir que o TTL (Tempo de Vida) seja gerenciado por uma rotina agendada (Cronjob) que limpa tokens expirados do banco.

## Out of Scope
Explicitly excluded. Documented to prevent scope creep.

| Feature | Reason |
| --- | --- |
| Implementação no Redis | Decidido via ADR 0007 que usaremos Postgres inicialmente. A interface deixará preparado para o futuro, mas a infraestrutura Redis está fora do escopo. |
| Interface gráfica (Front-end) de Gestão de Dispositivos | O escopo abrange apenas a API backend (registro de auditoria e rotas de revogação); as telas do front-end serão tarefas de outra feature no cliente. |

---

## Assumptions & Open Questions
Every ambiguity is resolved or recorded here — nothing is left silently unclear.

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Estratégia do Cronjob | `@nestjs/schedule` e uma rota HTTP (`/auth/cleanup`) | Permite tanto limpeza autônoma nativa do NestJS quanto invocação externa por serviços de infraestrutura (K8s CronJob, Cloud Scheduler) | y |
| Formato do JTI | UUIDv4 embutido no payload do JWT | Padrão seguro, leve e nativo do Postgres (`uuid`) para buscas rápidas | y |
| Redução de TTL do Access Token | O TTL passará de `1d` para `15m` (15 minutos). O Refresh Token terá validade de `7d` | Segurança. Um JWT exposto vive no máximo 15 minutos, exigindo que o client use o Refresh Token (que é validado ativamente no banco) para estender o acesso | y |

**Open questions:** none — all resolved or logged above.

---

## User Stories

### P1: Refresh Token & Blacklist Core ⭐ MVP
**User Story**: As a backend system, I want to store and validate Refresh Tokens and Blacklisted JWTs via abstracted interfaces so that access can be securely prolonged or immediately revoked.

**Why P1**: Fundacional para a segurança da aplicação.

**Acceptance Criteria**:
1. WHEN a user logs in THEN system SHALL generate a Refresh Token and store its reference in Postgres via `IRefreshTokenRepository`.
2. WHEN a client makes a `POST /auth/refresh` request with a valid Refresh Token THEN system SHALL validate if it is active and not expired before issuing a new JWT.
3. WHEN a user calls `POST /auth/logout` THEN system SHALL add the current JWT's `jti` to the Blacklist via `IBlacklistRepository` and delete/revoke the active Refresh Token.
4. WHEN an API request contains a blacklisted JWT THEN system SHALL deny access (HTTP 401 Unauthorized).

**Independent Test**: Can demo by logging in, receiving both tokens, calling `POST /auth/logout`, and attempting to use the JWT on a protected route (must return 401).

---

### P2: Login Audit Event Tracking
**User Story**: As a security admin, I want all login attempts to be logged asynchronously so that we can track active devices without slowing down the login process.

**Why P2**: Necessário para rastreio e segurança futura, mas não bloqueia a mecânica pura de refresh/blacklist de funcionar.

**Acceptance Criteria**:
1. WHEN a login attempt occurs THEN system SHALL emit a `LoginAttemptedEvent` (`auth.login.attempted`, success or failure) containing user ID, IP address, user-agent, status, and `jti`.
2. WHEN the event is emitted THEN an async listener SHALL persist it to Postgres via `ILoginAuditRepository` without blocking the HTTP response.

**Independent Test**: Can demo by logging in and checking the audit table in the database for a new row containing the correct IP, user-agent, and `jti`.

---

### P3: Automated Cleanup (Cronjob)
**User Story**: As an infrastructure maintainer, I want expired tokens to be automatically deleted from the database so that the tables do not grow indefinitely and degrade read performance.

**Why P3**: Necessário em médio prazo para saúde do banco de dados (emulando o TTL do Redis).

**Acceptance Criteria**:
1. WHEN the scheduled cronjob runs THEN system SHALL delete all rows in Blacklist and Refresh Tokens where `expires_at < NOW()`.
2. WHEN an authorized HTTP request is made to `/auth/cleanup` THEN system SHALL manually trigger the same deletion routine.

**Independent Test**: Can demo by manually inserting an expired token into the database and triggering the cleanup either by waiting for the cron interval or by calling the HTTP endpoint to verify it is deleted.

---

## Edge Cases
- WHEN a user attempts to refresh with an already revoked refresh token THEN system SHALL deny access and log a potential security anomaly.
- WHEN the database is temporarily unreachable during the async audit event THEN system SHALL log the error to the application logger but NOT fail the user's login.

---

## Requirement Traceability
Each requirement gets a unique ID for tracking across design, tasks, and validation.

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| AUTH-SEC-01 | P1: Refresh/Blacklist | Done | Verified |
| AUTH-SEC-02 | P2: Login Audit | Done | Verified |
| AUTH-SEC-03 | P3: Automated Cleanup | Done | Verified |

**Coverage:** 3 total, 3 mapped to tasks, 0 unmapped ✅

---

## Success Criteria
How we know the feature is successful:
- [x] Testes E2E garantem que um JWT na blacklist é imediatamente rejeitado pelo `AuthGuard`.
- [x] O login responde rapidamente, provando que o log de auditoria está rodando de forma assíncrona.
- [ ] O banco de dados reflete apenas as tabelas estritamente necessárias, acessadas via Injeção de Dependência.
