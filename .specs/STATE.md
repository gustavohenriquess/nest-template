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
- **Phase / Task**: Phase 3 / T6 - Create Login Audit Event Listener (Aguardando commit)
- **Completed**: T1, T2, T3, T4, T5, T6
- **In-progress**: Fase 3 (Application) em andamento. T6 concluída com sucesso.
- **Next step**: O usuário deve executar os commits atômicos da T6; em seguida, iniciaremos a T7 (`AuthCleanupService`) — atenção: requer instalação de `@nestjs/schedule` no `package.json` e decisão sobre aplicação de ISP para `cleanupExpired` antes da T7.
- **Blockers**: Aguardando *Atomic Commits* pelo usuário (e instalação de `@nestjs/schedule` para T7).
- **Uncommitted files**: `package.json`, `package-lock.json`, `test/jest-e2e.json`, `src/auth/domain/events/*`, `src/auth/application/listeners/login-audit.listener.*`, `src/app.module.ts`, `.specs/features/auth-refresh-blacklist/tasks.md`, `.specs/STATE.md`, `ai/harness/tasks/2026-12-08-execution-t6.md`.
- **Branch**: `feat/ai`
