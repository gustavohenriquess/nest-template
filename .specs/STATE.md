# STATE

## Decisions

### AD-001
- **Decision**: O armazenamento de Refresh Tokens e da Blacklist será feito inicialmente no Postgres, mas encapsulado atrás de interfaces de Domínio rigorosas (`IBlacklistRepository`, `IRefreshTokenRepository`) seguindo S.O.L.I.D.
- **Reason**: Decisão mapeada no ADR-0007 para garantir entrega rápida inicial (usando a stack atual) com a garantia arquitetural de Inversão de Dependência (Dependency Inversion), tornando a substituição por Redis trivial se escalar.
- **Trade-off**: Acoplamento das validações de segurança em disco (Postgres) exigirá indexação forte no JTI para evitar gargalos de IO antes da possível migração para cache em memória.
- **Scope**: Camada de Auth e Core Security
- **Date**: 2026-08-12
- **Status**: active

## Handoff

- **Feature**: `.specs/features/auth-refresh-blacklist/`
- **Phase / Task**: Phase 2 / T4 - Implement PostgresRefreshTokenRepository (Aguardando commit)
- **Completed**: T1, T2, T3, T4
- **In-progress**: Fase 2 (Repositórios) em andamento. T4 concluída com sucesso.
- **Next step**: O usuário deve executar o commit atômico da T4; em seguida, iniciaremos a T5 (`PostgresLoginAuditRepository`) aplicando o mesmo ciclo TDD.
- **Blockers**: Aguardando *Atomic Commit* pelo usuário.
- **Uncommitted files**: `src/auth/infrastructure/persistence/postgres/postgres-refresh-token.repository.ts`, `src/auth/infrastructure/persistence/postgres/postgres-refresh-token.repository.spec.ts`, `.specs/features/auth-refresh-blacklist/tasks.md`, `.specs/STATE.md`, `ai/harness/tasks/2026-12-08-execution-t4.md`.
- **Branch**: `feat/ai`
