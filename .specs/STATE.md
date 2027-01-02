# STATE

## Decisions

### AD-001
- **Decision**: O armazenamento de Refresh Tokens e da Blacklist será feito inicialmente no Postgres, mas encapsulado atrás de interfaces de Domínio rigorosas (`BlacklistRepository`, `RefreshTokenRepository`) seguindo S.O.L.I.D.
- **Reason**: Decisão mapeada no ADR-0007 para garantir entrega rápida inicial (usando a stack atual) com a garantia arquitetural de Inversão de Dependência (Dependency Inversion), tornando a substituição por Redis trivial se escalar.
- **Trade-off**: Acoplamento das validações de segurança em disco (Postgres) exigirá indexação forte no JTI para evitar gargalos de IO antes da possível migração para cache em memória.
- **Scope**: Camada de Auth e Core Security
- **Date**: 2026-08-12
- **Status**: active

### AD-002
- **Decision**: Segregar `cleanupExpired(): Promise<number>` em uma interface dedicada `CleanableRepository` (com token multi-provider `CLEANABLE_TOKEN_REPOSITORIES`), removendo-a de `BlacklistRepository` e `RefreshTokenRepository`, e injetando-a com `@Optional()` no `AuthCleanupService`.
- **Reason**: Aplicar o Princípio da Segregação de Interface (ISP - SOLID) para permitir trocar o backend de persistência (ex.: Postgres para Redis com TTL nativo) sem obrigar repositórios com expiração nativa a implementarem métodos *no-op* de limpeza.
- **Trade-off**: Requer registrar os repositórios que necessitam de limpeza manual via provider `CLEANABLE_TOKEN_REPOSITORIES` no módulo NestJS.
- **Scope**: Camada de Auth (`domain/repositories`, `infrastructure/persistence`, `AuthCleanupService`)
- **Date**: 2026-12-08
- **Status**: active

### AD-003
- **Decision**: Padronizar os repositórios Prisma do módulo `auth` em `src/auth/infrastructure/persistence/prisma/prisma-*.repository.ts` (`PrismaBlacklistRepository`, `PrismaRefreshTokenRepository`, `PrismaLoginAuditRepository`), seguindo `.agents/rules/folder-structure.md`.
- **Reason**: Alinhar nomenclatura e estrutura de pastas com os demais módulos (`users`, `roles`, `permissions`), já que a implementação utiliza `PrismaService`.
- **Trade-off**: Requer atualização das referências de importação e dos nomes das classes em `AuthFeatureModule` e testes unitários.
- **Scope**: `src/auth/infrastructure/persistence/prisma/`, `src/auth/auth.module.ts`
- **Date**: 2026-12-20
- **Status**: active

### AD-004
- **Decision**: Mover a porta `BlacklistRepository` (interface e token `BLACKLIST_REPOSITORY`) para `src/core/auth/interfaces/blacklist.repository.ts`, eliminar o `JwtModule.registerAsync` duplicado em `AuthFeatureModule` (movendo `signOptions: { expiresIn: '15m' }` para `AuthModule` em `core/auth`) e tornar `AuthFeatureModule` `@Global()` exportando `BLACKLIST_REPOSITORY` via `useExisting: PrismaBlacklistRepository` (reutilizando a mesma instância registrada em `CLEANABLE_TOKEN_REPOSITORIES`).
- **Reason**: Remover a dependência invertida de `core/auth` para `auth/infrastructure/`, evitar configuração duplicada de JWT e garantir instância única de `PrismaBlacklistRepository`.
- **Trade-off**: `AuthFeatureModule` passa a ser `@Global()` apenas para expor o token `BLACKLIST_REPOSITORY` consumido opcionalmente pela `JwtStrategy`.
- **Scope**: `src/core/auth/`, `src/auth/auth.module.ts`, `src/auth/domain/repositories/`
- **Date**: 2026-12-20
- **Status**: superseded by AD-006

### AD-005
- **Decision**: Separar sessões multi-dispositivo em `auth.sessions` (`SessionRepository`, implementando `CleanableRepository`) vinculada por FK `sessionId` em `auth.refresh_tokens` (sem `activeOrganizationId?`, reservado para migration futura de multi-tenant), aplicar limite rígido configurável `AUTH_MAX_ACTIVE_SESSIONS` (default `5`) com expulsão LRU (`lastUsedAt`) e blacklist imediata no login (sem bloquear com `403`/`429`), e no `POST /api/v1/auth/refresh` diferenciar **reuso de token já revogado** (`isRevoked === true` → revogação global de todas as sessões + blacklist imediata de todos os `currentJti`s ativos) de **corrida concorrente** (duas requisições simultâneas com token válido onde uma perde o `rotate()` atômico com `count === 0` → retorna apenas `401` sem derrubar a sessão vencedora).
- **Reason**: Separa o caminho quente de alto volume (`refresh_tokens`) do estado estável dos dispositivos (`sessions`) para grandes escalas, permite logout completo do dispositivo mesmo omitindo qualquer um dos tokens (`POST /api/v1/auth/logout` `@Public()` retornando `401` se nenhuma credencial válida for fornecida), impede crescimento ilimitado de sessões por usuário sem bloqueá-lo, protege contra vazamento de credencial (Zero-Trust) e evita falso positivo em chamadas concorrentes legítimas já mitigado pelo `rotate()` atômico (PR #176).
- **Trade-off**: Mantém duas tabelas relacionadas (`sessions` e `refresh_tokens`) com limpeza via `CLEANABLE_TOKEN_REPOSITORIES`; clientes ainda devem preferir *single-flight lock* para evitar `401` na requisição perdedora da corrida.
- **Scope**: Camada de Config (`env.schema.ts`), Core Auth (`UserSession`, `JwtStrategy`, `BlacklistRepository`) e Auth (`prisma/schema/auth.prisma`, `Session`, `RefreshToken`, Use Cases, Controller)
- **Date**: 2026-12-26
- **Status**: active

### AD-006
- **Decision**: Mover `JwtStrategy`, guards de autenticação/autorização e a porta `BlacklistRepository` de `src/core/auth/` para `src/auth/`, unificar `AuthFeatureModule` e o `AuthModule` do core em um único `AuthModule` sem `@Global()`, e registrar `JwtAuthGuard`, `PolicyGuard` e `ApiKeyGuard` como `APP_GUARD` nele. `src/core/auth/` mantém só os decorators de metadados e `UserSession`.
- **Reason**: O core não deve depender do Auth. Com as dependências `Auth -> core` e `Auth -> Users`, os outros módulos usam só os decorators.
- **Trade-off**: `@ApiKey()` passa a gravar só metadados; a rota depende do `ApiKeyGuard` global registrado pelo `AuthModule`.
- **Scope**: `src/auth/`, `src/core/auth/`, `src/core/guards/`, `src/app.module.ts`
- **Date**: 2026-12-28
- **Status**: active

### AD-007
- **Decision**: Lockout de login por conta nas colunas `failedLoginCount`, `firstFailedAt` e `lockedUntil` de `auth.users` (`LoginLockout` / `PrismaLoginLockout`, um `UPDATE` atômico por falha), backoff dobrando de `AUTH_LOCKOUT_BASE_DURATION` até `AUTH_LOCKOUT_MAX_DURATION`. E-mail inexistente e conta bloqueada não rodam argon2: o mesmo `401` sai após `max(AUTH_LOGIN_REJECT_DELAY_MS, EMA do tempo dos argon2 reais)` mais até 10% (o hash falso saiu; a EMA é por instância, começa num hash de aquecimento no boot e descarta amostras acima de 5x, exceto a 3ª seguida); tentativas bloqueadas gravam `LoginAuditStatus.LOCKED`.
- **Reason**: O throttler por IP não impede brute force distribuído numa conta. O Postgres é a fonte única (sem depender do Redis) e o lock de linha conta falhas simultâneas; o atraso poupa CPU sob ataque.
- **Trade-off**: A EMA cobre só o argon2: ponta a ponta sobram ~4–5 ms das consultas do lockout. E-mails inexistentes não são contados. Qualquer um que saiba o e-mail consegue bloquear a conta por até `AUTH_LOCKOUT_MAX_DURATION`. Substitui a primeira versão com o contador no Redis.
- **Scope**: `src/auth/application/use-cases/login.use-case.ts`, `src/auth/infrastructure/persistence/prisma/`, `src/users/infrastructure/crypto/`, `prisma/schema/auth.prisma`, `src/core/config/env.schema.ts`
- **Date**: 2027-01-01
- **Status**: active

### AD-008
- **Decision**: Uma única `PasswordPolicy` (`src/users/application/services/password-policy.ts`), exportada pelo `UsersModule`, valida toda senha definida (criação, troca, reset e o seed do admin): NIST SP 800-63B com mínimo 8 e máximo 64 (env, decidido pelo usuário), sem composição, recusa igualdade com e-mail/parte local/nome, e HIBP por k-anonymity atrás da porta `BREACHED_PASSWORD_CHECKER` (ligado por padrão, timeout 1500 ms, fail-open por padrão; fail-closed responde 503 `APP-004`).
- **Reason**: Onda L4; o reset da L2 reutiliza a mesma regra. Todas as decisões confirmadas pelo usuário (HIBP ligado por padrão, 1,5 s, fail-open com warn).
- **Trade-off**: Fail-open aceita senha vazada enquanto o HIBP estiver fora; quem precisar do contrário usa `PASSWORD_BREACH_CHECK_FAIL_OPEN=false`.
- **Scope**: `src/users`, `src/core/config/env.schema.ts`, `src/core/errors`
- **Date**: 2026-12-31
- **Status**: active

### AD-009
- **Decision**: Reset de senha e verificação de e-mail com tokens opacos de uso único em `auth.account_tokens` (só o SHA-256, TTL por env, um token novo invalida os anteriores do tipo, lock por usuário na emissão) e envio pela porta `MAILER` (`log` em dev e testes, Resend em produção). O reset passa pela `PasswordPolicy` e pelo hash na fila do argon2 (`UserAccountWriter.hashNewPassword`) antes de gastar o token (`findActive`, depois `consume` atômico), então uma senha recusada ou um `503` mantêm o link válido.
- **Reason**: Onda L2. Reaproveita a política única da L4 (AD-008) e o limitador da fila do argon2 (#161); gastar o token antes obrigaria o usuário a pedir outro e-mail a cada senha recusada.
- **Trade-off**: A senha é verificada e o hash é calculado antes de saber se este pedido vence a corrida pelo token: dois resets simultâneos com o mesmo link gastam dois hashes e um recebe `400`. O reset não limpa o bloqueio de login (AD-007).
- **Scope**: `src/auth` (`AccountController`, use cases de conta, `PrismaAccountTokenRepository`), `src/users/application/ports/user-account-writer.*`, `src/core/mail`, `prisma/schema/account-tokens.prisma`
- **Date**: 2027-01-01
- **Status**: active

### AD-010
- **Decision**: Identidades de provedores externos (OIDC) ficam em `auth.external_identities`, únicas por (`provider`, `subject`) e uma por provedor por usuário, criadas junto com o usuário pela porta `USER_PROVISIONER` do módulo `users`. Todo login (senha ou social) termina no `SessionOpenerService` (sessão, tokens e auditoria), e cada tipo de login tem uma feature flag estrita no `env.schema.ts` (`AUTH_PASSWORD_LOGIN_ENABLED`, `OIDC_<PROVIDER>_ENABLED`); tipo desligado responde `404`.
- **Reason**: O `SessionOpenerService` dá ao login social as mesmas regras de sessão, tokens e auditoria do login por senha (que, depois do merge da L1, mantém o próprio fluxo por causa do lockout, do atraso na fila do argon2 e do retry após rehash concorrente); a transação OIDC vai num cookie assinado e o `jti` usado no Postgres, sem depender do Redis.
- **Trade-off**: `users.password` passou a aceitar `NULL`; `SessionLimit.verifiedPasswordHash` ficou opcional (o login social confere só o status).
- **Scope**: `src/auth/`, `src/users/application/ports/`, `prisma/schema/auth.prisma`, `src/core/config/env.schema.ts`
- **Date**: 2026-12-31
- **Status**: active

### AD-011
- **Decision**: Telemetria (logs, traces e métricas) vai ao Elasticsearch self-hosted pelo OTel Collector contrib já existente, com o exporter `elasticsearch` no schema nativo do OTel (`mapping.allowed_modes: [otel]`), ligado por um overlay de config (`OTEL_COLLECTOR_OVERLAY`) e serviços atrás do profile `observability`. Só a licença Basic (Elastic License 2.0).
- **Reason**: Nenhuma mudança na exportação do app; sem o overlay o Collector é o de antes; nada pago.
- **Trade-off**: A APM UI do Kibana não renderiza dados do exporter contrib (faltam os enriquecimentos do `elasticapm`), então os traces passam por um gateway EDOT Collector (Elastic License 2.0, grátis) no mesmo profile, que não substitui o contrib (não tem o exporter `prometheus` nem o connector `datadog`); os objetos `req`/`res`/`err` do pino viram `flattened`, fora do alcance do ES|QL.
- **Scope**: `docker-compose.yml`, `otel-collector/` (overlay e `edot-gateway.yml`), `elasticsearch/`, `kibana/`
- **Date**: 2027-01-01
- **Status**: active
- **Delivered**: PR #244 (2027-01-02); limites, fila do EDOT e adiamentos em `.specs/features/observability-elasticsearch/spec.md` (Decisões finais)

### AD-012
- **Decision**: Alertas sobre a telemetria no Elasticsearch ficam no ElastAlert 2 (regras em `elastalert/rules/`, destinos por env: webhook sempre, Slack e e-mail pelo SMTP do Resend opcionais). Nenhum recurso pago do Kibana (conectores, SLOs, service map, ML, Watcher).
- **Reason**: Os conectores de alerta do Kibana são pagos no Basic.
- **Trade-off**: Toda regra precisa de `timestamp_type: unix_ms` (o `@timestamp` do mapping otel vem em epoch ms no `_source`); limiares mudam por env ou no YAML, não numa UI.
- **Scope**: `elastalert/`
- **Date**: 2027-01-01
- **Status**: active

## Handoff

- **Feature**: `.specs/features/auth-multi-device-sessions/`
- **Phase / Task**: Approved — pronta para execução em 5 PRs pequenos (`PR 1: T1–T3`, `PR 2: T4–T7`, `PR 3: T8–T9`, `PR 4: T10–T13`, `PR 5: T14–T15`)
- **Completed**: Planejamento aprovado (`spec.md`, `design.md`, `tasks.md` com `Status: Approved`), decisão arquitetural registrada como `AD-005` (preservando `AD-003` e `AD-004` da Onda 1), specs alinhadas ao código atual de `origin/feat/ai` (PRs #172–#176). Feature anterior `auth-refresh-blacklist` concluída (`T1`–`T15`).
- **In-progress**: Nenhuma tarefa em execução.
- **Next step**: Iniciar **PR 1 — Schema, Config e Core Auth (`T1`–`T3`)** na ordem definida em `tasks.md`.
- **Blockers**: Nenhum.
- **Uncommitted files**: None (após merge do PR de aprovação das specs).
- **Branch**: `docs/approve-auth-multi-device-sessions-spec` (base: `origin/feat/ai`)
