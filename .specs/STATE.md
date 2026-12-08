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

## Handoff

- **Feature**: `.specs/features/auth-refresh-blacklist/`
- **Phase / Task**: Phase 4 / T8 - Create AuthCleanupController (Aguardando commit)
- **Completed**: T1, T2, T3, T4, T5, T6, Refactor ISP (`CleanableRepository`), T7, T8
- **In-progress**: Fase 4 (Integration) iniciada. T8 concluída com decorator `@ApiKey('CLEANUP_API_KEY')` + `ApiKeyGuard` genérico em `core/auth` e gate `full` (Unit + E2E) aprovado.
- **Next step**: O usuário deve remover os arquivos legados `src/auth/interface/guards/`, executar os commits atômicos da migration e da T8; em seguida, iniciaremos a T9 (`Update LoginUseCase` — TTL 15m, `jti`, emissão de `UserLoggedInEvent` e geração de `refreshToken`).
- **Blockers**: Aguardando *Atomic Commits* pelo usuário.
- **Uncommitted files**: `prisma/schema/migrations/20261208130355_add_auth_refresh_blacklist_audit/*`, `src/core/config/env.schema.*`, `src/core/auth/decorators/api-key.decorator.*`, `src/core/auth/guards/api-key.guard.*`, `src/core/auth/auth.module.ts`, `test/setup-env.ts`, `test/auth-cleanup.e2e-spec.ts`, `src/auth/interface/controllers/auth-cleanup.controller.*`, `src/auth/auth.module.ts`, `.specs/features/auth-refresh-blacklist/tasks.md`, `.specs/STATE.md`, `ai/harness/tasks/2026-12-08-execution-t8.md`.
- **Branch**: `feat/ai`
