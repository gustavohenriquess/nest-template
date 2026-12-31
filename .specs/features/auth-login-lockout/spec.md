# Lockout por conta (Onda L1)

## Problem Statement

O login só é limitado por IP (throttler), então um atacante com vários IPs testa senhas de uma conta sem limite.

## Goals

- [ ] Contar falhas de login por conta no Redis, com backoff progressivo e bloqueio temporário, sem revelar se a conta existe.

## Out of Scope

| Item | Motivo |
| --- | --- |
| Desbloqueio manual por admin ou por e-mail | Precisa de rota/fluxo novo; o bloqueio expira sozinho |
| Usuário inativo (`403`) | Comportamento atual mantido; não conta como falha |
| Fallback em memória do lockout | Decisão 3: fail-open, o throttler por IP continua limitando |
| Rodar o lockout com `CACHE_ENABLED=false` | Sem Redis não há contador compartilhado; o lockout fica desligado |
| Cache da blacklist no Redis | Retirado da L1 a pedido do dono |

---

## Assumptions & Open Questions

Respondidas pelo dono em 2026-12-31.

| # | Decisão | Default escolhido | Motivo | Confirmado? |
| --- | --- | --- | --- | --- |
| 1 | Limites e backoff | `AUTH_LOCKOUT_MAX_ATTEMPTS=5` falhas em `AUTH_LOCKOUT_WINDOW=15m` (a partir da 1ª falha). Na 5ª, bloqueio de `AUTH_LOCKOUT_BASE_DURATION=1m`, dobrando a cada falha seguinte (1m, 2m, 4m...) até `AUTH_LOCKOUT_MAX_DURATION=15m` | Padrão comum (OWASP); limites por env | s |
| 2 | Tentativas durante o bloqueio | Recusadas na hora com o mesmo `401`, **sem** consultar o usuário no banco nem verificar o hash, e **não** contam (não estendem o bloqueio) | Poupa banco e argon2 sob ataque; a resposta rápida só revela o bloqueio, que vale igual para e-mail inexistente | s |
| 3 | Chave da conta | `sha256` do e-mail normalizado (trim + lowercase); conta também e-mails inexistentes | Mesmo comportamento para conta existente ou não; o e-mail não fica em claro no Redis | s |
| 4 | Redis fora do ar no lockout | Fail-open com log `warn` | Login não pode cair junto com o Redis; o throttler por IP segue valendo. Fallback no Postgres descartado: `login_audits` não guarda e-mails inexistentes (bloquearia só contas reais, revelando-as) e é gravado de forma assíncrona; uma tabela nova poria a carga do ataque no banco | s |
| 5 | Auditoria | Novo `LoginAuditStatus.LOCKED` (migration separada) nas tentativas recusadas por bloqueio; a falha que dispara o bloqueio fica `FAILED` e gera log `warn` com `userId` (sem e-mail) | Distingue no audit a tentativa recusada sem expor isso na resposta | s |

**Open questions:** nenhuma. Conflito esperado com a L2 em `prisma/schema/auth.prisma`, resolvido no merge.

---

## User Stories

### P1: Lockout por conta ⭐ MVP

**User Story**: Como dono de uma conta, quero que tentativas seguidas de senha errada bloqueiem o login por um tempo, para que um atacante com muitos IPs não descubra minha senha.

**Acceptance Criteria (EARS)**:

1. **LOCK-01** WHEN um login falha por e-mail desconhecido ou senha errada THEN o sistema SHALL incrementar o contador da conta no Redis, com TTL `AUTH_LOCKOUT_WINDOW` a partir da primeira falha.
2. **LOCK-02** WHEN o contador chega a `AUTH_LOCKOUT_MAX_ATTEMPTS` THEN o sistema SHALL bloquear a conta por `AUTH_LOCKOUT_BASE_DURATION`; WHEN cada falha seguinte ocorre fora do bloqueio THEN a duração SHALL dobrar, limitada a `AUTH_LOCKOUT_MAX_DURATION`, e o contador SHALL viver pelo menos o bloqueio mais `AUTH_LOCKOUT_WINDOW`.
3. **LOCK-03** WHILE a conta está bloqueada, WHEN chega um login (senha certa ou errada) THEN o sistema SHALL responder `401` sem consultar o usuário nem verificar o hash, com a mesma mensagem da senha errada (`Incorrect email or password`) e não incrementar o contador.
4. **LOCK-04** WHEN um login tem sucesso THEN o sistema SHALL zerar o contador da conta.
5. **LOCK-05** WHEN uma tentativa é recusada por bloqueio THEN o sistema SHALL publicar `LoginAttemptedEvent` com status `LOCKED` (sem `userId`, só IP e User-Agent, pois o usuário não é consultado); WHEN uma falha dispara um bloqueio THEN SHALL logar `warn` com `userId` (ou `null`) e a duração, sem o e-mail.
6. **LOCK-06** WHEN o Redis está desligado (`CACHE_ENABLED=false`) ou falha THEN o login SHALL seguir sem lockout e logar `warn` na falha.
7. **LOCK-07** WHEN a aplicação sobe THEN os limites SHALL vir de `AUTH_LOCKOUT_MAX_ATTEMPTS` (inteiro ≥ 1), `AUTH_LOCKOUT_WINDOW`, `AUTH_LOCKOUT_BASE_DURATION` e `AUTH_LOCKOUT_MAX_DURATION` (durações), recusando `MAX_DURATION < BASE_DURATION`.

**Independent Test**: com o Redis ligado, 5 logins com senha errada, depois o login com a senha certa responde `401` igual ao de senha errada; o audit tem `LOCKED`.

---


## Edge Cases

- WHEN o e-mail vem com caixa ou espaços diferentes THEN SHALL contar na mesma chave.


## Requirement Traceability

| ID | Story | Status |
| --- | --- | --- |
| LOCK-01..07 | P1 Lockout | Verified |
