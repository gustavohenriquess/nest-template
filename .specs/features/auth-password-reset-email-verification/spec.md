# Reset de Senha e Verificação de E-mail (Onda L2) Specification

**Status**: Approved (decisões do dono em 2026-12-31)
**Base**: `origin/develop` em `70ff89b`

## Problem Statement

O template não tem como um usuário que esqueceu a senha recuperar o acesso sem um admin, nem como provar que o e-mail cadastrado pertence a ele. Também não existe nenhum envio de e-mail no projeto: não há porta, adapter nem dependência de SMTP.

## Goals

- [ ] Recuperar a senha por e-mail sem revelar quais e-mails estão cadastrados.
- [ ] Registrar em `users.emailVerifiedAt` que o dono do e-mail confirmou o endereço.
- [ ] Deixar o envio de e-mail atrás de uma porta (`MailerPort`), com um adapter de desenvolvimento que não depende de serviço externo.
- [ ] Permitir, por flag de ambiente, que o login exija e-mail verificado (padrão desligado).

## Out of Scope

| Feature | Reason |
| --- | --- |
| Cadastro público (signup) | Hoje só o admin cria usuários (`POST /users`) |
| Templates HTML/i18n de e-mail | Texto simples basta para o template |
| Fila/retentativa de envio | Envio síncrono; falha de envio fica no log (ver Edge Cases) |
| Rate limit por conta/e-mail | O throttler atual conta por IP; fica registrado como débito técnico |
| Lockout de login | Onda L1 |

---

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Provedor de e-mail em produção | Resend pela API HTTP (`fetch`), `MAIL_DRIVER=log|resend`, `RESEND_API_KEY`, `MAIL_FROM`; `log` é o padrão de dev e testes | Decisão do dono | y |
| Formato do link enviado | `AUTH_PASSWORD_RESET_URL` e `AUTH_EMAIL_VERIFICATION_URL` (URL do front); o token vai em `?token=`; verificação expira em 12 h | Decisão do dono | y |
| Quem recebe reset | Usuário existente e não removido (`deletedAt` nulo), qualquer status | Decisão do dono | y |
| Gatilho do e-mail de verificação | Enviado ao criar usuário (`POST /users`) e pelo endpoint de reenvio | Decisão do dono | y |
| Reenvio público ou autenticado | Público, por e-mail, resposta sempre igual | Decisão do dono | y |
| Verificar e-mail muda o status | Sim: `PENDING` vira `ACTIVE`; `INACTIVE` continua inativo | Decisão do dono ("verificou o e-mail, ativa a conta"); `INACTIVE` é desativação do admin | y |
| Troca de e-mail (PATCH) | Zera `emailVerifiedAt` | Decisão do dono | y |
| Reset concluído verifica o e-mail | Sim: grava `emailVerifiedAt` se nulo e ativa `PENDING`, como a verificação | Decisão do dono | y |
| Usuários existentes na migration | `emailVerifiedAt` nulo | Não há usuários nem sistemas usando o template | y |
| Rate limit | 5 req / 15 min por IP em `forgot-password`, `reset-password` e `verify-email/resend`; anônimo e autenticado | Decisão do dono | y |
| Token | 32 bytes aleatórios em hex, só o SHA-256 no banco (`generateOpaqueToken`) | Reuso do helper existente | y |
| Novo token invalida os anteriores | Sim, do mesmo tipo e usuário | Só o último link enviado vale | y |

**Open questions:** nenhuma.

---

## Implicit-Requirement Dimensions

| Dimension | Resolution |
| --- | --- |
| Input validation & bounds | Zod: `email` (string, máx. 254), `token` (64 hex), `password` com as mesmas regras do `POST /users` |
| Failure / partial-failure states | Token inválido, expirado ou usado → `400` com mensagem única; falha no envio do e-mail é logada e não muda a resposta |
| Idempotency / retry | Token é de uso único (consumo atômico); segunda tentativa → `400` |
| Auth boundaries & rate limits | Rotas `@Public()`; rate limit RL-01 |
| Concurrency / ordering | Dois resets simultâneos com o mesmo token: só um consome (`updateMany ... where usedAt is null`) |
| Data lifecycle / expiry | TTL por env (`AUTH_PASSWORD_RESET_TOKEN_TTL` padrão `30m`, `AUTH_EMAIL_VERIFICATION_TOKEN_TTL` padrão `12h`); tokens expirados ou usados são apagados pelo `AuthCleanupService` |
| Observability | Log com `userId` e tipo do token, nunca o token nem o e-mail |
| External-dependency failure | Erro do `MailerPort` é capturado e logado |
| State-transition integrity | Token: emitido → usado (irreversível) ou expirado; `emailVerifiedAt`: nulo → data, volta a nulo só na troca de e-mail |

---

## User Stories

### P1: Envio de e-mail atrás de uma porta ⭐ MVP

**User Story**: Como dev do template, quero enviar e-mails por uma porta para trocar o provedor sem mexer nos casos de uso.

**Acceptance Criteria**:

1. **MAIL-01** WHEN um caso de uso envia um e-mail AND `MAIL_DRIVER=log` (padrão) THEN o sistema SHALL registrar no log o destinatário mascarado e o assunto, sem enviar nada para fora.
2. **MAIL-02** WHEN o adapter de log recebe um e-mail fora de produção THEN o sistema SHALL incluir o corpo no log (para o dev copiar o link); WHERE `NODE_ENV=production` THEN o corpo SHALL ser omitido.
3. **MAIL-03** WHERE `MAIL_DRIVER=resend` WHEN um e-mail é enviado THEN o sistema SHALL fazer `POST https://api.resend.com/emails` com `Authorization: Bearer RESEND_API_KEY` e `from = MAIL_FROM`; IF a resposta não é 2xx THEN SHALL lançar erro.
4. **MAIL-04** WHERE `MAIL_DRIVER=resend` AND `RESEND_API_KEY` ausente THEN o app SHALL recusar subir.

### P1: Reset de senha ⭐ MVP

**User Story**: Como usuário que esqueceu a senha, quero receber um link para criar outra.

**Acceptance Criteria**:

1. **RESET-01** WHEN `POST /api/v1/auth/forgot-password` recebe um e-mail THEN o sistema SHALL responder `202` com o mesmo corpo, exista ou não o usuário.
2. **RESET-02** WHEN o e-mail pertence a um usuário não removido THEN o sistema SHALL gerar um token opaco, guardar só o SHA-256 com `expiresAt = agora + AUTH_PASSWORD_RESET_TOKEN_TTL` (padrão 30 min), invalidar os tokens de reset anteriores do usuário e enviar o link pelo `MailerPort`.
3. **RESET-03** WHEN o e-mail não existe THEN o sistema SHALL não gravar token e não enviar e-mail.
4. **RESET-04** WHEN `POST /api/v1/auth/reset-password` recebe token válido e nova senha aceita pela `PasswordPolicy` (com o e-mail e o nome do usuário) THEN o sistema SHALL trocar a senha (argon2, pela fila do `PasswordHasher`), marcar o token como usado, revogar todas as sessões, refresh tokens e access tokens do usuário e responder `204`.
5. **RESET-05** WHEN o token não existe, expirou, já foi usado ou é de outro tipo THEN o sistema SHALL responder `400` com a mesma mensagem e não mudar a senha.
6. **RESET-06** WHEN o reset é concluído THEN o sistema SHALL gravar `emailVerifiedAt` se nulo e mudar `PENDING` para `ACTIVE`.
7. **RESET-07** WHEN a `PasswordPolicy` recusa a nova senha (`400`), o HIBP em fail-closed responde `503` ou a fila do argon2 está cheia (`503` com `Retry-After`) THEN o sistema SHALL responder o erro sem marcar o token como usado e sem mudar a senha.
8. **RESET-08** WHEN o reset é concluído THEN o sistema SHALL zerar `failedLoginCount`, `firstFailedAt` e `lockedUntil` (o mesmo `LoginLockout.reset` do login com sucesso); WHEN o reset é recusado (token inválido, `PasswordPolicy`, `503`) THEN SHALL não mexer no bloqueio.

### P1: Verificação de e-mail ⭐ MVP

**User Story**: Como operador, quero saber que o usuário controla o e-mail cadastrado.

**Acceptance Criteria**:

1. **VERIFY-01** WHEN um usuário é criado (`POST /users`) THEN o sistema SHALL emitir um token de verificação (`AUTH_EMAIL_VERIFICATION_TOKEN_TTL`, padrão 12 h) e enviar o link.
2. **VERIFY-02** WHEN `POST /api/v1/auth/verify-email` recebe token válido THEN o sistema SHALL gravar `emailVerifiedAt`, mudar `PENDING` para `ACTIVE` (`INACTIVE` continua), marcar o token como usado e responder `204`.
3. **VERIFY-03** WHEN o token é inválido, expirado, usado ou de outro tipo THEN o sistema SHALL responder `400`.
4. **VERIFY-04** WHEN `POST /api/v1/auth/verify-email/resend` recebe um e-mail THEN o sistema SHALL responder `202` com o mesmo corpo; IF o usuário existe, não foi removido e não está verificado THEN SHALL emitir novo token (invalidando os anteriores) e enviar o link.
5. **VERIFY-05** WHEN o e-mail do usuário muda (PATCH) THEN o sistema SHALL zerar `emailVerifiedAt` e apagar, na mesma transação, os tokens de reset e verificação não usados; um token gerado durante a troca SHALL não ser enviado ao e-mail antigo.
6. **VERIFY-06** WHEN o admin cria um usuário THEN a resposta SHALL não esperar o envio do e-mail de verificação.

### P1: Login exige e-mail verificado (flag)

1. **LOGIN-01** WHERE `AUTH_REQUIRE_VERIFIED_EMAIL=true` WHEN um usuário ativo com senha correta e `emailVerifiedAt` nulo faz login THEN o sistema SHALL responder `403` (`Email not verified`) sem abrir sessão.
2. **LOGIN-02** WHERE a flag está desligada (padrão) THEN o login SHALL seguir como hoje.

### P1: Rate limit

1. **RL-01** WHEN o mesmo IP passa de 5 chamadas em 15 min em `forgot-password`, `reset-password`, `verify-email` ou `verify-email/resend` THEN o sistema SHALL responder `429` com `Retry-After`.

---

## Edge Cases

- WHEN o `MailerPort` falha THEN `forgot-password` e `resend` SHALL responder `202` mesmo assim e logar o erro (sem token nem e-mail); a criação do usuário SHALL não falhar.
- WHEN dois `reset-password` usam o mesmo token ao mesmo tempo THEN só um SHALL responder `204`.
- WHEN dois pedidos geram token para o mesmo usuário ao mesmo tempo THEN só o último SHALL continuar válido (lock por usuário).
- WHEN o usuário é removido (soft delete) depois de emitido o token THEN o token SHALL ser recusado com `400`; na remoção física ele é apagado em cascata.
- WHEN a resposta de `forgot-password` é para um e-mail cadastrado ou não THEN o corpo e o status SHALL ser idênticos.

---

## Requirement Traceability

| Requirement ID | Story | Status |
| --- | --- | --- |
| MAIL-01..04 | P1: Porta de e-mail | Verified |
| RESET-01..08 | P1: Reset | Verified |
| VERIFY-01..06 | P1: Verificação | Verified |
| LOGIN-01..02 | P1: Flag de login | Verified |
| RL-01 | P1: Rate limit | Verified |

## Success Criteria

- [x] Todos os IDs acima cobertos por teste unitário e e2e.
- [x] Cobertura 100%, lint, build, e2e e `make test-docker` verdes.
