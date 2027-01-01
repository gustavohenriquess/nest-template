# Lockout por conta (Onda L1)

## Problem Statement

O login só é limitado por IP (throttler), então um atacante com vários IPs testa senhas de uma conta sem limite.

## Goals

- [ ] Contar falhas de login por conta no Postgres (linha do usuário), com backoff progressivo e bloqueio temporário, sem revelar na resposta se a conta existe ou está bloqueada.
- [ ] Recusar e-mail inexistente e conta bloqueada sem argon2, com um atraso parecido com o de um hash real.

## Out of Scope

| Item | Motivo |
| --- | --- |
| Desbloqueio manual por admin ou por e-mail | Precisa de rota/fluxo novo; o bloqueio expira sozinho |
| Usuário inativo (`403`) | Comportamento atual mantido; não conta como falha |
| Contar e-mails inexistentes | Não há linha para guardar o contador; a resposta já é igual (atraso) |
| Login social | Não existe ainda; quando existir (L3/OIDC) não deve consultar nem contar o lockout |
| Cache da blacklist no Redis | Retirado da L1 a pedido do dono |

---

## Assumptions & Open Questions

Decisões do dono (2026-12-31 e revisões de 2027-01-01, que trocaram o Redis pelo Postgres, o hash falso pelo atraso e o atraso fixo pelo adaptativo).

| # | Decisão | Escolha | Motivo | Confirmado? |
| --- | --- | --- | --- | --- |
| 1 | Limites e backoff | `AUTH_LOCKOUT_MAX_ATTEMPTS=5` falhas em `AUTH_LOCKOUT_WINDOW=15m` (a partir da 1ª falha). Na 5ª, bloqueio de `AUTH_LOCKOUT_BASE_DURATION=1m`, dobrando a cada falha seguinte (1m, 2m, 4m...) até `AUTH_LOCKOUT_MAX_DURATION=15m` | Padrão comum (OWASP); limites por env | s |
| 2 | Onde fica o contador | Colunas `failedLoginCount`, `firstFailedAt` e `lockedUntil` em `auth.users` (migration separada), um `UPDATE` atômico por falha | Fonte única, sem depender do Redis; o lock de linha ordena falhas simultâneas | s |
| 3 | Tentativas durante o bloqueio | Mesmo `401` sem argon2, após o atraso; não contam (o `UPDATE` ignora a linha bloqueada) | Não estende o bloqueio e não gasta CPU sob ataque | s |
| 4 | E-mail inexistente | Sem argon2 (o hash falso saiu): mesmo `401` após o atraso adaptativo (decisão 5) | Decisão do dono; tempo parecido com o de uma senha errada | s |
| 5 | Valor do atraso | `max(AUTH_LOGIN_REJECT_DELAY_MS, EMA)` mais 0 a 10% aleatórios. A EMA (alpha 0,1, em memória por instância) é do tempo de cada `argon2.verify` real (senha errada e login com sucesso), começando num único hash de aquecimento com senha aleatória no boot; amostra acima de 5x a EMA é descartada, a não ser na 3ª seguida (aí a EMA estava baixa demais e volta a subir). A env vira o piso (padrão `12`, era `18` antes do argon2 OWASP (#245), p50 do argon2 em 4+ núcleos) | Acompanha o hardware e a carga sem calibração manual; nenhum hash extra por requisição | s |
| 6 | Auditoria | `LoginAuditStatus.LOCKED` (migration separada) nas tentativas recusadas por bloqueio, agora com `userId`; a falha que dispara o bloqueio fica `FAILED` e gera log `warn` com `userId` e `lockedUntil` (sem e-mail) | Distingue no audit a tentativa recusada sem expor isso na resposta | s |

**Open questions:** nenhuma. Conflito esperado com a L2 em `prisma/schema/auth.prisma`, resolvido no merge.

---

## User Stories

### P1: Lockout por conta ⭐ MVP

**User Story**: Como dono de uma conta, quero que tentativas seguidas de senha errada bloqueiem o login por um tempo, para que um atacante com muitos IPs não descubra minha senha.

**Acceptance Criteria (EARS)**:

1. **LOCK-01** WHEN um login falha por senha errada numa conta existente THEN o sistema SHALL incrementar `failedLoginCount` num único `UPDATE`, reiniciando em 1 (com `firstFailedAt` = agora) quando a janela `AUTH_LOCKOUT_WINDOW` (a partir de `firstFailedAt`, ou do fim do último bloqueio) acabou.
2. **LOCK-02** WHEN a contagem chega a `AUTH_LOCKOUT_MAX_ATTEMPTS` THEN o sistema SHALL gravar `lockedUntil` = agora + `AUTH_LOCKOUT_BASE_DURATION`; WHEN cada falha seguinte ocorre fora do bloqueio e dentro da janela THEN a duração SHALL dobrar, limitada a `AUTH_LOCKOUT_MAX_DURATION`.
3. **LOCK-03** WHILE `lockedUntil` está no futuro, WHEN chega um login (senha certa ou errada) THEN o sistema SHALL responder `401 Incorrect email or password` sem argon2, após o atraso (LOCK-08), e não incrementar a contagem.
4. **LOCK-04** WHEN um login tem sucesso ou um reset de senha pelo link é concluído THEN o sistema SHALL zerar `failedLoginCount`, `firstFailedAt` e `lockedUntil`.
5. **LOCK-05** WHEN uma tentativa é recusada por bloqueio THEN o sistema SHALL publicar `LoginAttemptedEvent` com status `LOCKED` e o `userId`; WHEN uma falha dispara um bloqueio THEN SHALL logar `warn` com `userId` e `lockedUntil`, sem o e-mail.
6. **LOCK-06** WHEN falhas da mesma conta chegam ao mesmo tempo THEN todas SHALL ser contadas (sem perda por corrida).
7. **LOCK-07** WHEN a aplicação sobe THEN os limites SHALL vir de `AUTH_LOCKOUT_MAX_ATTEMPTS` (inteiro ≥ 1), `AUTH_LOCKOUT_WINDOW`, `AUTH_LOCKOUT_BASE_DURATION` e `AUTH_LOCKOUT_MAX_DURATION` (durações), recusando `MAX_DURATION < BASE_DURATION`, e o piso do atraso de `AUTH_LOGIN_REJECT_DELAY_MS` (inteiro ≥ 0, padrão `12`, era `18` antes do argon2 OWASP (#245)).
8. **LOCK-08** WHEN o e-mail não existe ou a conta está bloqueada THEN o sistema SHALL esperar (setTimeout) `max(AUTH_LOGIN_REJECT_DELAY_MS, EMA)` mais um valor aleatório de 0 a 10% dele e responder o mesmo `401` da senha errada, sem argon2. Senha errada em conta existente continua verificando o hash real.
9. **LOCK-09** WHEN um `argon2.verify` real termina (senha errada ou login com sucesso) THEN o sistema SHALL somar o tempo dele à EMA (alpha 0,1); WHEN a amostra passa de 5x a EMA THEN SHALL descartá-la, exceto a partir da 3ª seguida; WHEN a aplicação sobe THEN SHALL iniciar a EMA com um único hash de uma senha aleatória.

**Independent Test**: 5 logins com senha errada; depois o login com a senha certa responde `401` igual ao de senha errada, o audit tem `LOCKED` e `auth.users.lockedUntil` está no futuro.

---

## Edge Cases

- WHEN o e-mail vem com caixa ou espaços diferentes THEN SHALL achar a mesma conta (normalização do `UserAuthReader`).
- WHEN o usuário está inativo e a senha está certa THEN SHALL manter o `403` sem contar falha.

## Enumeração de contas (residual)

- A EMA cobre só o tempo do argon2. Senha errada numa conta existente ainda faz duas consultas a mais que o e-mail inexistente (checagem do bloqueio e o `UPDATE` da contagem), e a conta bloqueada faz uma (a checagem).
- Medido ponta a ponta com o atraso adaptativo (Apple M5 com carga de fundo, Postgres local, 200 amostras intercaladas de cada; a EMA dentro do app ficou em ~47 ms, contra 18 ms do argon2 isolado): com piso 18, senha errada p50 62,7 / p95 71,1 ms, e-mail inexistente p50 57,2 / p95 63,1 ms, conta bloqueada p50 61,3 / p95 67,4 ms. Com piso 0: 58,1 / 65,4, 53,1 / 57,4 e 56,5 / 61,3 ms.
- A diferença que sobra, ~5 ms entre senha errada e e-mail inexistente e ~4 ms entre conta bloqueada e e-mail inexistente, ainda é mensurável com dezenas de amostras. O throttler por IP e o próprio bloqueio limitam o número de amostras por conta. O atraso fixo de 18 ms teria deixado ~35 ms de diferença nessa mesma máquina.
- O jitter de 0–10% não esconde uma diferença sistemática; ele só evita um tempo constante.

## Requirement Traceability

| ID | Story | Status |
| --- | --- | --- |
| LOCK-01..09 | P1 Lockout | Verified |
