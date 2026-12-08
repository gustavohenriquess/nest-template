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
- **Phase / Task**: Phase 2 / T5 - Implement PostgresLoginAuditRepository (Aguardando commit — Fase 2 concluída)
- **Completed**: T1, T2, T3, T4, T5
- **In-progress**: Fase 2 (Repositórios) 100% concluída.
- **Next step**: O usuário deve executar o commit atômico da T5; em seguida, iniciaremos a Fase 3 (Application) com a T6 (`LoginAuditListener`) — atenção: requer instalação de `@nestjs/event-emitter` no `package.json`.
- **Blockers**: Aguardando *Atomic Commit* pelo usuário (e instalação de `@nestjs/event-emitter` para T6).
- **Uncommitted files**: `src/auth/infrastructure/persistence/postgres/postgres-login-audit.repository.ts`, `src/auth/infrastructure/persistence/postgres/postgres-login-audit.repository.spec.ts`, `.specs/features/auth-refresh-blacklist/tasks.md`, `.specs/STATE.md`, `ai/harness/tasks/2026-12-08-execution-t5.md`.
- **Branch**: `feat/ai`
