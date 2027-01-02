# Public Signup & Resilient Email Context

**Gathered:** 2027-01-02
**Spec:** `.specs/features/public-signup-email/spec.md`
**Status:** Ready for design (awaiting owner approval of spec.md)

---

## Feature Boundary

Adicionar cadastro público de usuários (`POST /api/v1/auth/register`) atrás da feature flag `AUTH_PUBLIC_SIGNUP_ENABLED` (desligada por padrão), com anti-enumeração, verificação de e-mail obrigatória (`PENDING -> ACTIVE`), rate limit por IP e por e-mail normalizado, suporte a HTML + texto na porta `MAILER`, retentativas transitórias no `ResendMailer` e bloqueio condicional de `MAIL_DRIVER=log` em produção (boot e runtime).

---

## Implementation Decisions

### Cadastro público e ciclo de vida da conta (Q1, Q2)
- Flag `AUTH_PUBLIC_SIGNUP_ENABLED` com default `false`; quando desligada, `POST /api/v1/auth/register` retorna `404`, fica oculta do Swagger e não gera efeitos colaterais.
- Nova conta nasce sempre com `status: PENDING` e papel `BASIC` (privilegiando o mínimo; campos privilegiados no body são ignorados ou recusados).
- Validação de senha reutiliza integralmente `PasswordPolicy` e fila Argon2 (`AD-008`, `#161`), antes da verificação de existência para não expor timing diferente nem poluir a cota.
- Anti-enumeração: `POST /api/v1/auth/register` sempre responde `202 Accepted` com corpo genérico (sem `userId` e sem `409 Conflict`).
  - E-mail inédito: cria usuário + emite `UserCreatedEvent` -> e-mail de verificação.
  - E-mail `ACTIVE` existente: envia e-mail discreto avisando que já existe cadastro com caminho para recuperação de senha, sem alterar a conta.
  - E-mail `INACTIVE` ou soft-deleted (`deletedAt != null`): não altera, não reativa e não envia e-mail, retornando o mesmo `202`.
  - Conflito concorrente na constraint única de `email`: tratado sem retornar `409` nem `500`.

### Envio de e-mail e bloqueio em produção (Q3, Q4)
- Resend permanece como o único provedor real. Não adicionar SMTP, `nodemailer` nem Mailpit.
- `MAIL_DRIVER` continua `'log' | 'resend'`.
- Em `NODE_ENV=production` com `MAIL_DRIVER=log`:
  - No boot: recusa subir se cadastro público, confirmação de e-mail ou reset de senha estiverem ligados.
  - Em runtime: recusa ligar qualquer uma dessas funções via API de flags.
  - Com todas desligadas: sobe normalmente.
- `MailMessage` ganha `html?: string` opcional (preservando `text: string` obrigatório) nos dois drivers.
- Templates HTML + texto limpos para verificação de e-mail, reset de senha e aviso de conta existente.
- `ResendMailer` realiza até 2 retentativas (máx. 3 tentativas no total) com backoff curto apenas em `429`, `5xx`, timeout e erro de rede; nunca faz retry em `4xx` definitivos (`400`, `401`, `403`, `422`).
- Sem fila persistente e sem outbox.

### Rate limit e descoberta (Q5)
- `GET /api/v1/auth/providers` expõe `publicSignup: boolean`.
- Rate limit por IP no cadastro: `5 req / 15 min` (mesmo padrão de `AccountThrottle`).
- Rate limit por e-mail normalizado: `3 envios / 15 min` somando cadastro/aviso, reenvio de verificação e esqueci minha senha (`#162`).
  - `CACHE_ENABLED=true`: contador distribuído no Redis.
  - `CACHE_ENABLED=false` (ou Redis indisponível): fallback automático para contador em memória local por instância, no padrão de `src/core/cache/redis-throttler.storage.ts`.

### Alinhamentos paralelos
- **Feature Flags (SPEC paralelo)**: `AUTH_PUBLIC_SIGNUP_ENABLED` e `AUTH_EMAIL_VERIFICATION_ENABLED` seguem o contrato do SPEC paralelo de Feature Flags (Postgres, mutáveis em runtime sem restart, valor inicial do `.env`, desligada = `404` e fora do Swagger). Este SPEC não redefine persistência nem endpoints de flags.
- **Log de Auditoria (SPEC paralelo)**: cadastro público e verificação de e-mail emitem eventos de domínio consumíveis pelo SPEC paralelo de Log de Auditoria. Este SPEC não redefine persistência nem consulta de auditoria.

### Agent's Discretion
- Redação e visual limpo dos templates HTML + texto (desde que compatíveis com clientes de e-mail comuns e sem dados sensíveis extras).
- Valores exatos do backoff curto com jitter entre as 2 retentativas no `ResendMailer`.
- Estrutura interna do serviço de rate limit por e-mail normalizado usando chave SHA-256.

### Declined / Undiscussed Gray Areas → Assumptions
- Registrados em `spec.md` (`## Assumptions & Open Questions`): reenvio para conta `PENDING` existente (`202` sujeito ao limite por e-mail), `400` no DTO antes de consultar existência, `503` com `Retry-After` em Argon2 cheia/HIBP fail-closed, conexão à role `BASIC` se existir no banco, backoff curto com jitter e hash SHA-256 na chave do contador por e-mail.

---

## Specific References
- `.specs/features/auth-password-reset-email-verification/spec.md` (decisões L2 já confirmadas)
- `src/core/cache/redis-throttler.storage.ts` (padrão de fallback Redis -> memória local)
- `src/core/infrastructure/mail/resend.mailer.spec.ts` (evidência do adapter Resend existente)
- `https://resend.com/docs/api-reference/emails/send-email` (API HTTP do Resend)

---

## Deferred Ideas
- Fila persistente / outbox de e-mails (`#164`).
- Envio automático de verificação na troca de e-mail via `PATCH /users/:id` (`#163`).
- Normalização Unicode e lista local de senhas comuns (`#160`).
- Driver SMTP / Mailpit (explicitamente descartado em Q3).
- Alertas do ElastAlert por e-mail (adiado pelo dono).
- Multi-tenant / organizações / convites (pausado).
