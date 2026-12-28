# Multi-Tenant RBAC Context

**Gathered:** 2026-12-28
**Spec:** `.specs/features/multi-tenant-rbac/spec.md`
**Status:** Ready for owner review (Stage 1)

---

## Feature Boundary

Esta feature adiciona RBAC multi-tenant opcional (`ORGANIZATIONS_ENABLED`), papel global `SUPER_ADMIN`, catálogo global de permissões `modulo:acao`, `Membership` N:N, troca de `activeOrganizationId` na sessão, modelo híbrido de papéis (sistema + customizados por org), delegação com teto anti-escalação, gestão direta de membros, convites por e-mail com token único/expiração e revogação imediata via `BlacklistedToken`.

Fora do escopo: `Team/Group`, chaves de permissão livres por tenant, provedor SMTP/e-mail concreto, SSO/SAML/SCIM, billing e front-end.

---

## Implementation Decisions

### Modo com e sem Organization (`Q1 = 1A`)
- Flag booleana `ORGANIZATIONS_ENABLED` em `src/core/config/env.schema.ts` com default `false`, seguindo o padrão `*_ENABLED` (`PUBSUB_ENABLED`, `BIGQUERY_ENABLED`, `STORAGE_ENABLED`, `CACHE_ENABLED`).
- `false`: rotas de organização, membros, convites e troca de org respondem `404`; login não exige `organizationId`; RBAC opera em escopo global.
- `true`: RBAC de equipe exige `activeOrganizationId` válido na sessão/JWT.

### Organizações por usuário, membros e convites (`Q2 = 2B`)
- Relação `Membership` N:N entre `User` e `Organization`.
- `activeOrganizationId` entra em `auth.sessions` e no payload JWT (fechando a reserva deixada em `AD-005`).
- Gestão direta de membros (listar, adicionar por `userId`/`email`, alterar papel/permissões, remover) e fluxo completo de convite por e-mail com token único e expiração.

### Papéis e catálogo (`Q3 = 3A`, `Q4 = 4A`)
- Papéis de sistema/template somente leitura: `ORG_OWNER`, `ORG_ADMIN`, `MEMBER`.
- Papéis customizados por organização, com nome único por tenant.
- `SUPER_ADMIN` global gerencia organizações e catálogo global `modulo:acao`.
- Empresas não criam chaves de permissão livres.
- No modo `ORGANIZATIONS_ENABLED=false`, `ADMIN` mantém equivalência de administrador global e as rotas `users`, `roles` e `permissions` migram de `@Roles('ADMIN')` para permissões `modulo:acao`.

### Delegação e anti-escalação (`Q5 = 5A`)
- Sem `Team/Group` na v1.
- Manager só delega, cria/edita papéis customizados ou cria convites com permissões que ele mesmo possui.
- Manager não remove nem rebaixa membro que detenha permissões fora do seu próprio subconjunto.

### Revogação imediata (`Q6 = 6A`)
- Uso de `BlacklistedToken` (`jti`) para invalidar imediatamente access tokens afetados em alterações de papel/permissão, edição/exclusão de papel customizado, remoção de membro e desativação/soft-delete de usuário.
- Na remoção de org, invalida apenas o contexto daquela org sem destruir sessões ativas em outras orgs.
- Na desativação/soft-delete de usuário, revoga todas as sessões e refresh tokens.

### Agent's Discretion (delegado via Zeus)
Padrões seguros registrados em `spec.md` (`Assumptions & Open Questions`, `y - Q8 delegated`):
- `AUTH_INVITE_TTL_HOURS=168` (7 dias; limites 1..720h).
- Convite para e-mail sem conta fica `PENDING` até cadastro com mesmo e-mail e aceite autenticado (case-insensitive).
- Novo convite para mesmo `(organizationId, email)` revoga o pendente anterior; membro já ativo retorna `409`.
- Formato de permissão `^[a-z][a-z0-9-]*:[a-z][a-z0-9-*]*$`, único globalmente.
- Seleção inicial de `activeOrganizationId` no login: `organizationId` pedido válido > associação ativa mais recente > `null`.

### Declined / Undiscussed Gray Areas → Assumptions
- Nenhum provedor SMTP/e-mail existe no repo; envio de convite será abstraído atrás de interface interna sem integração externa nesta spec.

---

## Specific References

- `AD-005` em `.specs/STATE.md` (reserva de `activeOrganizationId` em `auth.sessions`).
- `prisma/schema/auth.prisma` e `prisma/seed.ts` (permissão `basic:view` já segue `modulo:acao`).
- `src/core/auth/guards/policy.guard.ts` (guard global atual com lógica OR).

---

## Deferred Ideas

- Integração concreta de provedor de e-mail (SMTP/SES/Resend).
- `Team/Group` para escopo hierárquico de delegação.
- SSO/SAML/SCIM e billing por organização.
