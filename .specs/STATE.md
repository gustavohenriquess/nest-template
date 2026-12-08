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
- **Phase / Task**: Phase 4 / T11 - Update JwtStrategy for Blacklist (Aguardando commit)
- **Completed**: T1, T2, T3, T4, T5, T6, Refactor ISP (`CleanableRepository`), T7, T8, T9, Refactor SRP (`opaque-token.helper`), T10, Refactor DRY (cookie `expires`), T11
- **In-progress**: Fase 4 (Integration) em andamento. T11 concluída: `JwtStrategy.validate` verifica `BlacklistRepository.isRevoked(payload.jti)`, lança `UnauthorizedException` quando revogado e propaga `jti` e `exp` em `UserSession`, com provider `BLACKLIST_REPOSITORY` registrado/exportado em `AuthModule` (`src/core/auth/auth.module.ts`) sem dependência circular.
- **Next step**: O usuário deve executar o commit atômico da T11; em seguida, iniciaremos a T12 (`Create RefreshTokenUseCase` — rotação de refresh token com detecção de reuso e revogação em família).
- **Blockers**: Aguardando *Atomic Commit* pelo usuário.
- **Uncommitted files**: `src/core/auth/interfaces/user-session.interface.ts`, `src/core/auth/interfaces/user-session.interface.spec.ts`, `src/core/auth/strategies/jwt.strategy.ts`, `src/core/auth/strategies/jwt.strategy.spec.ts`, `src/core/auth/auth.module.ts`, `test/auth.e2e-spec.ts`, `.specs/features/auth-refresh-blacklist/tasks.md`, `.specs/STATE.md`, `ai/harness/tasks/2026-12-08-execution-t11.md`.
- **Branch**: `feat/ai`
