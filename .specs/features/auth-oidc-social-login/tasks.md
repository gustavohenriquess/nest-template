# Login social via OIDC — Tasks

**Spec**: `.specs/features/auth-oidc-social-login/spec.md`
**Design**: `.specs/features/auth-oidc-social-login/design.md`
**Status**: Approved

Gate de cada tarefa: `npm run lint`, `npm run typecheck`, `npm run test:cov` (100%). Gate final: `npm run test:e2e` em banco descartável e `make test-docker`.

| ID | Tarefa | Requisitos | Arquivos principais | Verificação |
| --- | --- | --- | --- | --- |
| T1 | Schema: `auth.external_identities` e `users.password` anulável, em migration própria | OIDC-20, OIDC-27, D-06 | `prisma/schema/auth.prisma`, `prisma/schema/migrations/20261231120000_auth_external_identities/` | `prisma migrate deploy` no banco de teste; typecheck |
| T2 | Env: flags estritas por tipo de login, variáveis por provedor, regras de boot | OIDC-11, OIDC-16, OIDC-17, OIDC-30, D-07 | `src/core/config/env.schema.ts`, `.env.example`, `test/.env.e2e` | `env.schema.spec.ts` |
| T3 | Flag da senha e listagem de tipos | OIDC-12, OIDC-14, OIDC-15 | `auth.controller.ts`, `login-methods.ts` | unit + e2e `login-methods.e2e-spec.ts` |
| T4 | `SessionOpenerService` extraído do `LoginUseCase`; `verifiedPasswordHash` opcional | OIDC-04 | `session-opener.service.ts`, `login.use-case.ts`, `prisma-session.repository.ts` | specs do login seguem verdes |
| T5 | Users: `UserProvisioner` (create aninhado com identidade) e `password` nulo no mapeamento | OIDC-22, D-02, D-03, D-06 | `src/users/application/ports/user-provisioner.*`, `prisma-user.repository.ts` | unit |
| T6 | `ExternalIdentityRepository` (Prisma) | OIDC-20, OIDC-21, OIDC-26, OIDC-27 | `src/auth/domain/repositories/external-identity.repository.ts`, `prisma-external-identity.repository.ts` | unit |
| T7 | `OidcLoginUseCase`: resolve identidade → vínculo → criação, status, sessão, auditoria | OIDC-04, OIDC-20…26, D-04, D-05, D-11 | `oidc-login.use-case.ts` | unit |
| T8 | Provedores: Google, Workspace (`hd`), Apple (segredo ES256, nome do form), Entra (`tid`/`iss`, `tid:oid`) | OIDC-30…32, OIDC-40…43, OIDC-50…54 | `src/auth/infrastructure/oidc/oidc-providers.ts`, `apple-client-secret.ts` | unit |
| T9 | Cliente OIDC (`openid-client`): URL de autorização com PKCE/state/nonce, troca e validação, mapeamento de erros | OIDC-01…03, OIDC-05, OIDC-13 | `oidc-client.service.ts`, `oidc-transaction.codec.ts` | unit |
| T10 | `OidcController`: `authorize`, `callback` GET/POST, cookie `oidc_tx`, redirects de sucesso/erro, `404` de provedor desligado | OIDC-01, OIDC-02, OIDC-04, OIDC-05, OIDC-10, OIDC-41, D-08, D-09 | `oidc.controller.ts`, `auth-cookies.ts`, `auth.module.ts` | unit + e2e `oidc-login.e2e-spec.ts` (provedor fake via `fetch` stub, sem rede) |
| T11 | D-02: guards negam rotas protegidas com roles/permissões vazias ou nulas; rotas só autenticadas funcionam | D-02 | specs dos guards, `jwt.strategy.spec.ts`, e2e | unit + e2e |
| T12 | Docs: guia de autenticação (pt-br/en), `docs/technical-debt.md`, ADR candidata em `STATE.md` | — | `docs/` | revisão |

Rastreabilidade: OIDC-01…05, 10…18, 20…23, 25…27, 30…32, 40…43, 50…54 mapeados acima; OIDC-24 removido; OIDC-60/61 adiados.
