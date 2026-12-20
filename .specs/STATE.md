# STATE

## Decisions

### AD-001
- **Decision**: O armazenamento de Refresh Tokens e da Blacklist será feito inicialmente no Postgres, mas encapsulado atrás de interfaces de Domínio rigorosas (`IBlacklistRepository`, `IRefreshTokenRepository`) seguindo S.O.L.I.D.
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
- **Status**: active

## Handoff

- **Feature**: `.specs/features/auth-refresh-blacklist/`
- **Phase / Task**: Phase 4 / T15 - Create Logout Route (Feature completa — aguardando commit)
- **Completed**: T1, T2, T3, T4, T5, T6, Refactor ISP (`CleanableRepository`), T7, T8, T9, Refactor SRP (`opaque-token.helper`), T10, Refactor DRY (cookie `expires`), T11, T12, Refactor `UserRepository` (`findWithRolesAndPermissions`), T13, T14, T15
- **In-progress**: Todas as tarefas (T1–T15) da feature `auth-refresh-blacklist` concluídas! T15 expôs `POST /api/v1/auth/logout` autenticado (`204 No Content`), revogando o JWT na Blacklist, revogando o Refresh Token e limpando ambos os cookies HTTP-Only, validado com 6/6 suítes E2E (29/29 testes) e 86/86 suítes unitárias (432/432 testes).
- **Next step**: O usuário deve executar o commit atômico da T15 para finalizar a feature `auth-refresh-blacklist`.
- **Blockers**: Aguardando *Atomic Commit* pelo usuário.
- **Uncommitted files**: `src/auth/interface/controllers/auth.controller.ts`, `src/auth/interface/controllers/auth.controller.spec.ts`, `test/auth.e2e-spec.ts`, `.specs/features/auth-refresh-blacklist/tasks.md`, `.specs/STATE.md`, `ai/harness/tasks/2026-12-08-execution-t15.md`.
- **Branch**: `feat/ai`
