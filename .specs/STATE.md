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
- **Phase / Task**: Phase 3 / Pré-T7 - Segregação ISP (`CleanableRepository`) concluída (Aguardando commit)
- **Completed**: T1, T2, T3, T4, T5, T6, Refactor ISP (`CleanableRepository`)
- **In-progress**: Fase 3 (Application) em andamento. Contratos de limpeza segregados conforme AD-002.
- **Next step**: O usuário deve executar o commit atômico do refactor ISP e instalar `@nestjs/schedule` (`npm install @nestjs/schedule`); em seguida, iniciaremos a T7 (`AuthCleanupService`).
- **Blockers**: Aguardando *Atomic Commit* do refactor ISP e instalação de `@nestjs/schedule` pelo usuário.
- **Uncommitted files**: `src/auth/domain/repositories/*`, `src/auth/infrastructure/persistence/postgres/postgres-blacklist.repository.*`, `src/auth/infrastructure/persistence/postgres/postgres-refresh-token.repository.ts`, `.specs/features/auth-refresh-blacklist/design.md`, `.specs/features/auth-refresh-blacklist/tasks.md`, `.specs/STATE.md`, `ai/harness/changes/2026-12-08-segregate-cleanable-repository-isp.md`.
- **Branch**: `feat/ai`
