# Multi-Tenant RBAC (Optional Organization & Delegation) Specification

**Status**: Draft — aguardando aprovação do dono
**Base**: `origin/feat/ai` (`46cccb4`, pós-PR #188)

## Problem Statement

O módulo atual de autenticação e autorização suporta sessões multi-dispositivo (`auth.sessions`), refresh tokens rotativos e blacklist por `jti`, mas opera apenas com papéis e permissões globais (`Role.name` e `Permission.name` com `@unique` global) e rotas administrativas acopladas a `@Roles('ADMIN')`.

Não existe suporte a múltiplas organizações (tenants) com isolamento de dados, troca de organização ativa na sessão, gestão de membros/convites ou delegação controlada com proteção contra escalação de privilégio. Sem isso, o `nest-template` não atende aplicações SaaS B2B nem cenários single-tenant que precisem de RBAC granular com catálogo `modulo:acao`.

## Goals

- [ ] Permitir operar o mesmo código com `ORGANIZATIONS_ENABLED=false` (padrão, escopo global sem `Organization`) ou `ORGANIZATIONS_ENABLED=true` (multi-tenant com `activeOrganizationId` na sessão/JWT).
- [ ] Entregar gestão completa de organizações, `Membership` N:N, troca de organização ativa, gestão direta de membros e fluxo completo de convite por e-mail com token único e expiração.
- [ ] Adotar modelo híbrido de papéis (sistema/template somente leitura `ORG_OWNER`, `ORG_ADMIN`, `MEMBER` + papéis customizados isolados por organização) e catálogo global `modulo:acao` gerenciado por `SUPER_ADMIN`.
- [ ] Impor teto anti-escalação na delegação e gestão de papéis/membros/convites: nenhum manager concede, edita ou remove permissões fora do próprio subconjunto efetivo.
- [ ] Garantir revogação imediata de JWTs ativos afetados via `BlacklistedToken` (`jti`) em alterações de papéis/permissões, edição/exclusão de papel customizado, remoção de membro e desativação de usuário.

## Out of Scope

Explicitly excluded. Documented to prevent scope creep.

| Feature | Reason |
| --- | --- |
| Entidade `Team/Group` (subgrupos dentro da organização) | Excluída da v1 por decisão de escopo (`Q5`) |
| Chaves de permissão livres criadas por tenant | Empresas só combinam chaves do catálogo global `modulo:acao` (`Q4`) |
| Integração concreta com provedor SMTP/e-mail externo | O repo não possui cliente de e-mail/mailer; envio fica atrás de interface interna nesta spec |
| SSO, SAML, OIDC corporativo e SCIM | Fora do escopo desta entrega |
| Billing, planos, limites de assentos ou cotas comerciais | Fora do escopo desta entrega |
| Interface gráfica (front-end) | Escopo exclusivo de API backend |

---

## Must never

| # | Must never | Criterion |
| --- | --- | --- |
| N1 | Nenhum usuário ou manager concede a si mesmo ou a terceiros uma permissão que não possui (nem atribui `SUPER_ADMIN`). | DEL-01, DEL-02, DEL-03, DEL-04, ROL-03, INV-02 |
| N2 | Nenhum dado, papel, membro, convite ou permissão vaza entre organizações (Org A nunca lê nem altera Org B). | TEN-03, TEN-04, ROL-04, MEM-02, INV-04 |
| N3 | Usuário removido da organização ou desativado não continua operando nela. | REV-03, REV-04, TEN-03 |
| N4 | Com `ORGANIZATIONS_ENABLED=false`, nenhum fluxo de auth ou RBAC exige `Organization`. | MOD-01, MOD-02, MOD-03 |
| N5 | Nenhuma organização fica sem ao menos 1 `ORG_OWNER` ativo. | MEM-04, MEM-05 |

## External behavior

None - o repositório não possui cliente ou provedor de e-mail/SMTP instalado (confirmado em `src/`, `package.json`, `src/core/config/env.schema.ts` e `.env.example`). O disparo de convites por e-mail será abstraído atrás de uma porta interna sem chamada a serviço externo nesta spec.

## Assumptions & Open Questions

Every ambiguity is resolved or recorded here - nothing is left silently unclear.

Only what no quoted reply settles: a default the code settles, one the user delegated or declined, and each question not yet asked (`n`). A question the user answered lives in `## Answers` and its criteria, never again here.

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| TTL padrão do convite (`2B`) | `AUTH_INVITE_TTL_HOURS=168` (7 dias), validado via Zod como inteiro `>= 1` e `<= 720` (30 dias) | Evita convites perpétuos e permite ajuste por ambiente seguindo `env.schema.ts` | y - Q8 delegated |
| Convite para e-mail sem conta existente (`2B`) | Convite permanece `PENDING` até expirar; convidado cria conta com o mesmo e-mail e aceita autenticado (`user.email === invite.email`, case-insensitive) | Evita criação implícita de contas e mantém auth sob o fluxo padrão de cadastro/login | y - Q8 delegated |
| Duplicidade/reenvio de convite pendente (`2B`) | Novo convite para o mesmo `(organizationId, email)` revoga o token `PENDING` anterior e emite novo token único (máximo 1 `PENDING` por par); convidar membro já ativo retorna `409 Conflict` | Impede acúmulo de tokens válidos e garante comportamento previsível no reenvio | y - Q8 delegated |
| Formato do catálogo `modulo:acao` (`4A`) | Lowercase seguindo `^[a-z][a-z0-9-]*:[a-z][a-z0-9-*]*$`, único globalmente (ex.: `users:read`, `roles:write`, `members:invite`, `rbac:delegate`) | Mantém compatibilidade com `basic:view` já existente em `prisma/seed.ts` e padroniza validações Zod | y - Q8 delegated |
| Seleção inicial de `activeOrganizationId` no login (`2B`) | Se o cliente enviar `organizationId` válido em que é membro ativo, usa-o; senão seleciona a associação ativa mais recente; sem org ativa, faz login com `activeOrganizationId: null` (restrito a rotas pessoais, criação de org se autorizado e aceite de convite) | Garante UX sem bloqueio para usuários recém-cadastrados ou convidados que ainda não pertencem a nenhuma org | y - Q8 delegated |

**Open questions:** none - all resolved or logged above.

## Answers

- Q1 Modo sem Organization (1A): "2B, resto recomendado" (1A selecionado: `ORGANIZATIONS_ENABLED=false` por padrão; `false` desabilita rotas de org com 404 e opera global; `true` exige org ativa no RBAC de equipe) - criteria MOD-01, MOD-02, MOD-03, MOD-04
- Q2 Organizações por usuário, membros e convites (2B): "2B, resto recomendado" (2B selecionado: múltiplas orgs N:N, `activeOrganizationId` na sessão, troca de org ativa, gestão direta de membros e convite por e-mail com token único e expiração) - criteria TEN-01, TEN-02, TEN-03, TEN-04, MEM-01, MEM-02, MEM-03, MEM-04, MEM-05, INV-01, INV-02, INV-03, INV-04, INV-05, INV-06, INV-07
- Q3 Papéis no multi-tenant (3A): "2B, resto recomendado" (3A selecionado: modelo híbrido com templates somente leitura `ORG_OWNER`, `ORG_ADMIN`, `MEMBER` + papéis customizados por organização) - criteria ROL-01, ROL-02, ROL-03, ROL-04, ROL-05
- Q4 `SUPER_ADMIN` e catálogo `modulo:acao` (4A): "2B, resto recomendado" (4A selecionado: `SUPER_ADMIN` global gerencia orgs e catálogo; sem chaves livres por tenant; no single-tenant `ADMIN` mantém equivalência e rotas migram de `@Roles('ADMIN')` para `modulo:acao`) - criteria ADM-01, ADM-02, ADM-03, CAT-01, CAT-02, CAT-03, MOD-03
- Q5 Escopo de delegação do manager (5A): "2B, resto recomendado" (5A selecionado: mesma org ou global no single-tenant + teto anti-escalação em atribuição/revogação, criação/edição de papéis, convites e remoção/rebaixamento; sem `Team/Group`) - criteria DEL-01, DEL-02, DEL-03, DEL-04, ROL-03, INV-02, Out of Scope
- Q6 Revogação imediata (6A): "2B, resto recomendado" (6A selecionado: blacklist imediata de `jti` em troca de papel/permissão, edição/exclusão de papel customizado, remoção de membro da org e desativação/soft-delete de usuário) - criteria REV-01, REV-02, REV-03, REV-04
- Q7 Invariantes `Must never`: "2B, resto recomendado" (7 OK: `N1`..`N5` aprovados) - criteria DEL-01, DEL-02, DEL-03, DEL-04, TEN-03, TEN-04, ROL-03, ROL-04, MEM-02, MEM-04, MEM-05, INV-02, INV-04, REV-03, REV-04, MOD-01, MOD-02, MOD-03
- Q8 Padrões seguros para convites e detalhes de baixa ambiguidade (delegação via Zeus): "use padrões seguros e documente-os na spec" - Assumptions

## Implicit-Requirement Dimensions

| Dimension | Resolution |
| --- | --- |
| Input validation & bounds | CAT-01, CAT-03, INV-01, INV-07 (`AUTH_INVITE_TTL_HOURS` 1..720, formato `modulo:acao`, e-mail normalizado em lowercase). |
| Failure / partial-failure states | TEN-03, ROL-02, INV-05, MEM-04 (rejeição atômica sem alterações parciais). |
| Idempotency / retry / duplicate handling | INV-03, INV-06, REV-01 (reenvio revoga token anterior; aceite duplo retorna `409`/`410`; blacklist idempotente). |
| Auth boundaries & rate limits | MOD-01, ADM-01, ADM-02, TEN-03, TEN-04, INV-04, INV-08 (`401`/`403`/`404`/`429`, rate limit em criação/aceite de convite). |
| Concurrency / ordering | MEM-05, INV-06 (transação/lock impede remover último `ORG_OWNER` e impede double-accept concorrente de convite). |
| Data lifecycle / expiry | INV-01, INV-07, REV-04 (TTL de convites, cleanup via `CleanableRepository`, revogação de sessões no soft-delete). |
| Observability | REV-05 (logs estruturados via `PinoLogger` para eventos críticos de RBAC/org/convite/revogação sem tokens brutos ou PII). |
| External-dependency failure | N/A because nenhum provedor externo de e-mail/SMTP é integrado nesta feature (`## External behavior`). |
| State-transition integrity | TEN-05, INV-05, INV-06 (org suspensa bloqueia operação; convite transita `PENDING` -> `ACCEPTED` / `REVOKED` / `EXPIRED` de forma irreversível). |

---

## User Stories

### P1: Modo Opcional via Feature Flag (`ORGANIZATIONS_ENABLED`) ⭐ MVP

**User Story**: As a template adopter, I want to toggle multi-tenant organizations via `ORGANIZATIONS_ENABLED` so that single-tenant apps run without organization overhead while SaaS apps enforce tenant isolation.

**Why P1**: Controla todo o contrato de rotas e sessão entre os modos single-tenant e multi-tenant.

**Acceptance Criteria**:

1. **MOD-01** WHERE `ORGANIZATIONS_ENABLED` is `false`, WHEN a client calls any organization, membership, invite, or switch-organization endpoint THEN the system SHALL return HTTP `404`.
2. **MOD-02** WHERE `ORGANIZATIONS_ENABLED` is `false`, WHEN a user logs in via `POST /api/v1/auth/login` without `organizationId` THEN the system SHALL issue tokens without requiring an `Organization` and with `activeOrganizationId` omitted or `null`.
3. **MOD-03** WHERE `ORGANIZATIONS_ENABLED` is `false`, WHEN authorization evaluates `users`, `roles`, or `permissions` endpoints THEN the system SHALL enforce explicit `modulo:acao` permissions in global scope while preserving equivalent global administrator access for `ADMIN`.
4. **MOD-04** WHERE `ORGANIZATIONS_ENABLED` is `true`, WHEN an authenticated user calls an organization-scoped RBAC endpoint without an active `activeOrganizationId` in the session THEN the system SHALL return HTTP `403`.

**Independent Test**: Subir com `ORGANIZATIONS_ENABLED=false`, logar sem org, confirmar `404` nas rotas de org e `200` em `GET /api/v1/users` para `ADMIN`. Subir com `true` e confirmar exigência de org ativa nas rotas de equipe.

---

### P1: `SUPER_ADMIN` e Catálogo Global `modulo:acao` ⭐ MVP

**User Story**: As a platform `SUPER_ADMIN`, I want to manage organizations and the global `modulo:acao` permission catalog so that tenants only compose approved permissions without inventing arbitrary keys.

**Why P1**: Define a fonte única de verdade de permissões e impede criação arbitrária de chaves por tenant.

**Acceptance Criteria**:

1. **ADM-01** WHEN a `SUPER_ADMIN` calls organization administration endpoints (`POST`/`GET`/`PATCH` platform organizations) THEN the system SHALL execute the operation across tenants regardless of `activeOrganizationId`.
2. **ADM-02** IF a non-`SUPER_ADMIN` user attempts to create, update, or delete entries in the global permission catalog or manage platform organizations THEN the system SHALL return HTTP `403`.
3. **ADM-03** WHEN an organization user creates or updates a custom role or assigns direct permissions THEN the system SHALL accept only permission IDs or keys already present in the global catalog.
4. **CAT-01** WHEN a `SUPER_ADMIN` creates a permission in the global catalog THEN the system SHALL validate `name` against `^[a-z][a-z0-9-]*:[a-z][a-z0-9-*]*$` and reject invalid formats with HTTP `400`.
5. **CAT-02** WHEN a duplicate permission `name` is submitted to the global catalog THEN the system SHALL return HTTP `409`.
6. **CAT-03** IF a tenant-scoped request attempts to create a free-form permission key not registered in the global catalog THEN the system SHALL return HTTP `403` (or `400` if unknown ID on role binding).

**Independent Test**: Autenticar como `SUPER_ADMIN`, cadastrar `reports:read` no catálogo, confirmar `400` para formato inválido e `409` para duplicata. Autenticar como `ORG_OWNER` e confirmar `403` ao tentar criar chave no catálogo.

---

### P1: Multi-Organização, `activeOrganizationId` e Isolamento de Tenant ⭐ MVP

**User Story**: As a user belonging to multiple organizations, I want to switch my active organization in the session so that every RBAC check and resource query stays strictly isolated to the active tenant.

**Why P1**: Núcleo do isolamento multi-tenant (`N2`) sobre `auth.sessions` (`AD-005`).

**Acceptance Criteria**:

1. **TEN-01** WHERE `ORGANIZATIONS_ENABLED` is `true`, WHEN a user logs in with multiple active memberships THEN the system SHALL set `activeOrganizationId` to the requested valid `organizationId` or, if omitted, the most recently joined active organization, and include `activeOrganizationId` in the session and JWT payload.
2. **TEN-02** WHERE `ORGANIZATIONS_ENABLED` is `true`, WHEN an authenticated user without any active membership logs in THEN the system SHALL return HTTP `200` with `activeOrganizationId: null`, allowing only personal routes, invite acceptance, and organization creation if permitted.
3. **TEN-03** WHEN an authenticated user calls the switch-organization endpoint with an `organizationId` where the user has an active membership THEN the system SHALL update `auth.sessions.activeOrganizationId`, blacklist the previous access token `jti`, and return fresh tokens scoped to the new organization.
4. **TEN-04** IF an authenticated user calls switch-organization or any tenant-scoped endpoint targeting an organization where the user is not an active member THEN the system SHALL return HTTP `403` without exposing whether the organization exists or returning its data.
5. **TEN-05** WHILE an organization status is suspended or inactive, WHEN a non-`SUPER_ADMIN` member calls a tenant-scoped endpoint or switches into that organization THEN the system SHALL return HTTP `403`.

**Independent Test**: Criar Org A e Org B, associar usuário apenas à Org A, confirmar troca válida para Org A e `403` ao tentar trocar ou ler recursos da Org B.

---

### P1: Modelo Híbrido de Papéis (Templates de Sistema + Customizados por Org) ⭐ MVP

**User Story**: As an `ORG_OWNER` or delegated manager, I want read-only system template roles (`ORG_OWNER`, `ORG_ADMIN`, `MEMBER`) plus custom roles scoped to my organization so that teams have standard defaults and tenant-specific flexibility.

**Why P1**: Permite RBAC customizado por empresa sem colisão de nomes nem alteração dos papéis padrão.

**Acceptance Criteria**:

1. **ROL-01** WHEN an organization is created THEN the system SHALL make system template roles (`ORG_OWNER`, `ORG_ADMIN`, `MEMBER`) available as read-only roles within the organization without duplicating global permission definitions.
2. **ROL-02** IF any user (including `ORG_OWNER`) attempts to edit or delete a system template role (`ORG_OWNER`, `ORG_ADMIN`, `MEMBER`) THEN the system SHALL return HTTP `403`.
3. **ROL-03** WHEN an authorized manager creates or updates a custom role in the active organization THEN the system SHALL require all attached permissions to be a subset of the actor's own effective permissions and reject any excess permission with HTTP `403`.
4. **ROL-04** WHEN a manager creates a custom role with a `name` that already exists in another organization (Org B) but not in the active organization (Org A) THEN the system SHALL allow creation in Org A; if the `name` already exists in Org A, the system SHALL return HTTP `409`.
5. **ROL-05** WHEN a manager deletes a custom role that is currently assigned to one or more active members THEN the system SHALL reject the deletion with HTTP `409` unless the API explicitly receives reassignment/force confirmation, and in all cases keep `N5` intact.

**Independent Test**: Criar papel `BILLING_VIEWER` na Org A e na Org B com sucesso, validar `409` ao duplicar na mesma org, e validar `403` ao tentar editar `ORG_ADMIN` ou incluir permissão fora do escopo do ator.

---

### P1: Delegação com Teto Anti-Escalação ⭐ MVP

**User Story**: As a security owner, I want managers to delegate only permissions they actually possess so that no user can escalate themselves or others beyond their own authority.

**Why P1**: Garante o invariante crítico `N1` em todas as operações de atribuição, remoção e edição de acesso.

**Acceptance Criteria**:

1. **DEL-01** IF a user with delegation permission attempts to assign a role or direct permission containing any permission key absent from the actor's own effective permissions THEN the system SHALL return HTTP `403`.
2. **DEL-02** IF a non-`SUPER_ADMIN` user attempts to assign, grant, or revoke the `SUPER_ADMIN` role THEN the system SHALL return HTTP `403`.
3. **DEL-03** IF a user attempts to grant permissions or assign a higher role to themselves THEN the system SHALL return HTTP `403`.
4. **DEL-04** IF a manager attempts to remove, deactivate, or demote a member who holds any permission absent from the manager's own effective permissions THEN the system SHALL return HTTP `403`.

**Independent Test**: Criar manager com `{users:read, rbac:delegate}` e alvo com `{users:read, billing:write}`; confirmar `403` quando o manager tentar conceder `billing:write`, atribuir `SUPER_ADMIN`, auto-escalar ou remover o alvo.

---

### P1: Gestão Direta de Membros e Proteção do Último `ORG_OWNER` ⭐ MVP

**User Story**: As an `ORG_OWNER` or `ORG_ADMIN`, I want to list, add, update roles/permissions, and remove members within my organization while ensuring the organization always keeps at least one active `ORG_OWNER`.

**Why P1**: Entrega o gerenciamento direto de membros (`Q2 = 2B`) e garante o invariante `N5`.

**Acceptance Criteria**:

1. **MEM-01** WHEN an authorized manager adds an existing user by `userId` or `email` to the active organization THEN the system SHALL create an active `Membership` scoped to the active organization and return HTTP `201`; if the user is already an active member, the system SHALL return HTTP `409`.
2. **MEM-02** WHEN an authorized manager lists, updates, or removes members THEN the system SHALL scope all reads and writes strictly to `activeOrganizationId` and return HTTP `404` for a `memberId`/`userId` outside that organization.
3. **MEM-03** WHEN an authorized manager updates a member's roles or direct permissions within the actor's effective permission subset THEN the system SHALL persist the update atomically and trigger immediate token revocation (`REV-01`).
4. **MEM-04** IF removing a member or changing a member's role would leave the organization with zero active `ORG_OWNER` members THEN the system SHALL reject the request with HTTP `409`.
5. **MEM-05** IF two concurrent requests attempt to remove or demote the last remaining `ORG_OWNER` of an organization THEN the system SHALL serialize the check transactionally so exactly one succeeds only when another active `ORG_OWNER` remains, and the other returns HTTP `409`.

**Independent Test**: Org com 1 `ORG_OWNER`: tentar remover ou rebaixar e confirmar `409`. Adicionar segundo `ORG_OWNER`, disparar duas remoções simultâneas e confirmar que apenas 1 completa e 1 retorna `409`.

---

### P1: Convites por E-mail com Token Único e Expiração ⭐ MVP

**User Story**: As an authorized manager, I want to invite people by email with a unique expiring token so that new or existing users can join my organization securely.

**Why P1**: Requisito explícito de `2B` (`Q2`).

**Acceptance Criteria**:

1. **INV-01** WHEN an authorized manager creates an invite with normalized lowercase `email`, optional roles/direct permissions, and TTL `AUTH_INVITE_TTL_HOURS` (default `168`, bounds `1..720`) THEN the system SHALL store a hashed single-use token in status `PENDING` with `expiresAt` and dispatch the invite through the internal notification port without logging the raw token.
2. **INV-02** IF an invite payload includes any role or direct permission outside the inviter's own effective permissions THEN the system SHALL reject the invite creation with HTTP `403`.
3. **INV-03** WHEN a manager creates a new invite for an `(organizationId, email)` that already has a `PENDING` invite THEN the system SHALL revoke the previous pending invite and issue a new unique token; if that email already belongs to an active member, the system SHALL return HTTP `409`.
4. **INV-04** WHEN an authorized manager lists or revokes invites THEN the system SHALL restrict access strictly to `activeOrganizationId` and return HTTP `404` for invites belonging to another organization.
5. **INV-05** IF a user calls invite acceptance with an expired token THEN the system SHALL return HTTP `410`; if the token is invalid or revoked THEN the system SHALL return HTTP `404` or `410`; if the authenticated user's email does not match `invite.email` (case-insensitive) THEN the system SHALL return HTTP `403`.
6. **INV-06** WHEN two concurrent requests attempt to accept the same valid `PENDING` invite token THEN the system SHALL transition the invite atomically to `ACCEPTED` once, create the `Membership` with the invited roles/permissions, and reject the losing request with HTTP `409` or `410`.
7. **INV-07** WHEN the scheduled cleanup routine executes THEN the system SHALL purge expired invites via `CleanableRepository` without affecting `PENDING` non-expired invites or created memberships.
8. **INV-08** IF a client exceeds the configured throttle limit on invite creation or invite acceptance endpoints THEN the system SHALL return HTTP `429`.

**Independent Test**: Criar convite, reenviar para o mesmo e-mail verificando revogação do token antigo, tentar aceitar com usuário de outro e-mail (`403`), aceitar com e-mail correto (`200`/`201`) e reenviar o mesmo token (`409`/`410`).

---

### P1: Revogação Imediata via `BlacklistedToken` (`jti`) & Auditoria ⭐ MVP

**User Story**: As a security owner, I want RBAC changes, member removals, and user deactivations to revoke affected active access tokens immediately so that revoked privileges cannot linger until JWT expiration.

**Why P1**: Implementa `Q6 (6A)` e protege `N3`.

**Acceptance Criteria**:

1. **REV-01** WHEN a user's roles or direct permissions are changed (in global or organization scope) THEN the system SHALL immediately add the `currentJti` of all affected active sessions to `BlacklistedToken` so those access tokens return HTTP `401` on the next request until refreshed with updated claims.
2. **REV-02** WHEN a custom role is updated or deleted THEN the system SHALL immediately blacklist the `currentJti` of all active sessions belonging to members holding that role in the affected organization.
3. **REV-03** WHEN a member is removed from an organization THEN the system SHALL immediately blacklist the `currentJti` of that user's active sessions whose `activeOrganizationId` matches the removed organization and clear that organization context without revoking active access to other organizations.
4. **REV-04** WHEN a user is deactivated or soft-deleted THEN the system SHALL immediately revoke all active `Session` and `RefreshToken` records for that user and blacklist all active `currentJti` values so every subsequent request returns HTTP `401`.
5. **REV-05** WHEN any role/permission mutation, delegation denial, member removal, invite creation/acceptance/revocation, or immediate revocation occurs THEN the system SHALL emit a structured `PinoLogger` log entry containing actor, target, organization (when applicable), action, and affected count without raw tokens, passwords, or unnecessary PII.

**Independent Test**: Emitir access token válido para membro, remover permissão ou remover da org, e confirmar imediatamente HTTP `401` com o access token antigo antes de expirar os 15 minutos.

---

## Sources

- `.specs/STATE.md` (`AD-001`..`AD-005`) - arquitetura de auth, `CleanableRepository`, `BlacklistRepository` e reserva de `activeOrganizationId` em `auth.sessions`.
- `prisma/schema/auth.prisma` - models atuais `User`, `Role`, `Permission`, `Session`, `RefreshToken`, `BlacklistedToken`, `LoginAudit`.
- `src/core/config/env.schema.ts` - padrão de validação Zod e flags booleanas `*_ENABLED`.
- PR #188 (`46cccb4`, `origin/feat/ai`) - base atual com `auth-multi-device-sessions`.
- Decisões do dono via Zeus (`msg_77326b153cc4`, resposta verbatim `"2B, resto recomendado"`).
