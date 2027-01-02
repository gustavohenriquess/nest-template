# Cadastro Público de Usuário e Envio Resiliente de E-mail Specification

## Problem Statement

O `nest-template` permite apenas criação administrativa de usuários (`POST /api/v1/users`) e possui um módulo de e-mail limitado a texto simples, sem retentativas em falhas transitórias e que aceita `MAIL_DRIVER=log` em produção sem aviso. Produtos baseados no template precisam de cadastro público seguro (desligado por padrão, com anti-enumeração e proteção contra abuso) e de envio resiliente via Resend com templates HTML + texto.

## Goals

- [ ] Oferecer `POST /api/v1/auth/register` atrás da flag `AUTH_PUBLIC_SIGNUP_ENABLED` (default `false`), com `status: PENDING`, papel `BASIC`, `PasswordPolicy` e anti-enumeração (`202 Accepted` sempre).
- [ ] Evoluir `MAILER` (`MailMessage`) para suportar `html?: string` opcional junto de `text: string` obrigatório e entregar templates HTML + texto para verificação, reset de senha e aviso de conta existente.
- [ ] Tornar `ResendMailer` resiliente a falhas transitórias (`429`, `5xx`, timeout, rede) com até 2 retentativas e backoff curto, mantendo zero retry em `4xx` definitivos.
- [ ] Bloquear `MAIL_DRIVER=log` em `NODE_ENV=production` tanto no boot quanto em runtime sempre que qualquer função que envia e-mail estiver ligada.
- [ ] Adicionar rate limit por e-mail normalizado (`3 envios / 15 min`) com fallback automático Redis -> memória local (avançando no débito `#162`).

## Out of Scope

Explicitly excluded. Documented to prevent scope creep.

| Feature | Reason |
| --- | --- |
| Multi-tenant, organizações e convites | Frente pausada pelo dono |
| Driver SMTP, `nodemailer` e Mailpit | Descartado em Q3; Resend é o único provedor real |
| Fila persistente / outbox de e-mails | Fora de escopo em Q4; retentativas acontecem em memória no `ResendMailer` |
| Alertas do ElastAlert por e-mail | Adiado pelo dono |
| Interface gráfica / front-end | Apenas API e templates de e-mail |
| Login social (OIDC) | Já entregue na onda L3 |
| Mecânica interna de persistência e API de Feature Flags | Definida no SPEC paralelo de Feature Flags (apenas referenciada aqui) |
| Mecânica interna de persistência e consulta do Log de Auditoria | Definida no SPEC paralelo de Log de Auditoria (apenas eventos emitidos aqui) |

---

## Must never

| # | Must never | Criterion |
| --- | --- | --- |
| N1 | Com `AUTH_PUBLIC_SIGNUP_ENABLED` desligada, nenhuma rota permite cadastro público (nem gera efeitos colaterais). | SIGNUP-01 |
| N2 | Cadastro público nunca aceita `role`, `roles`, `permissions`, `status` ou `emailVerifiedAt` do body (sempre nasce `PENDING` com privilégio mínimo `BASIC`). | SIGNUP-04 |
| N3 | Em `NODE_ENV=production` com `MAIL_DRIVER=log`, o app nunca sobe nem permite ligar em runtime qualquer função que envia e-mail; com todas desligadas, sobe normalmente. | MAILGUARD-01, MAILGUARD-02, MAILGUARD-03 |
| N4 | Tokens brutos, senhas e `RESEND_API_KEY` nunca aparecem em logs, traces ou respostas HTTP (nem corpo de e-mail no `LogMailer` em produção). | MAIL-06, VERIFY-03 |
| N5 | Falha no provedor de e-mail nunca vaza erro interno ao cliente nem cria usuário fora da `PasswordPolicy` ou sem hash Argon2. | SIGNUP-06, MAIL-05 |

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| Resend HTTP API (`POST https://api.resend.com/emails`) aceita `from`, `to`, `subject`, `text` e `html` com `Authorization: Bearer <RESEND_API_KEY>`; retorna `200`/`201` ou `4xx`/`429`/`5xx`; timeout de 10s no adapter. | doc, test | `https://resend.com/docs/api-reference/emails/send-email` e `src/core/infrastructure/mail/resend.mailer.spec.ts` |
| Have I Been Pwned k-anonymity API (reutilizada pela `PasswordPolicy` / AD-008) recebe apenas os 5 primeiros chars hex do SHA-1, timeout de 1500ms, com modo fail-open ou fail-closed configurável por env. | test | `src/users/application/services/password-policy.spec.ts` e AD-008 em `.specs/STATE.md` |

## Assumptions & Open Questions

Only what no quoted reply settles: a default the code settles, one the user delegated or declined, and each question not yet asked (`n`).

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Conta `PENDING` já existente ao chamar `POST /api/v1/auth/register` | Mantém `202` genérico, não altera senha/status e dispara reenvio de verificação sujeito ao limite de `3 envios / 15 min` por e-mail | Evita dead-end para usuário que perdeu o primeiro link sem vazar existência da conta | y - Q2 delegated |
| Input inválido no DTO de cadastro (e-mail malformado, nome fora de `3..100`, senha reprovada pela `PasswordPolicy`) | Retorna `400` antes de consultar existência de conta ou consumir cota de envio | Consistente com `CreateUserSchema` / `PasswordPolicy` (AD-008) e evita poluir cota com requisições inválidas | y - Q1 delegated |
| Fila Argon2 cheia ou HIBP em fail-closed durante o cadastro | Retorna `503` com `Retry-After`, sem criar usuário nem enviar e-mail | Reutiliza exatamente o comportamento existente de `Argon2PasswordHasher` e `PasswordPolicy` (AD-008, `#161`) | y - Q1 delegated |
| Papel `BASIC` no banco durante o cadastro público | Conecta à role `BASIC` se ela existir (criada por `prisma/seed.ts`); não cria role on-the-fly | Evita acoplar o caso de uso ao seed e garante privilégio mínimo em ambientes semeados | y - Q1 delegated |
| Backoff curto entre as 2 retentativas do `ResendMailer` | Backoff exponencial curto com jitter (ex.: 200ms, 500ms) respeitando `Retry-After` quando razoável | Evita tempestade de chamadas ao Resend mantendo o request de background rápido | y - Q4 delegated |
| Chave do contador por e-mail no rate limit | Hash SHA-256 do e-mail normalizado (`trim().toLowerCase()`) | Alinhado ao padrão de não gravar e-mail/PII em chaves Redis (`#157`, `#162`) | y - Q5 delegated |

**Open questions:** none - all resolved or logged above.

## Answers

- Q1 Flag desligada por padrão, fluxo de criação e verificação: "Sim: AUTH_PUBLIC_SIGNUP_ENABLED desligada (false) por padrão (404 quando desligada, oculta do Swagger e sem efeitos colaterais). Ao cadastrar, cria User com status PENDING e papel BASIC, valida senha via PasswordPolicy e hash na fila Argon2, reaproveita o fluxo de verificação do PR #241 (UserCreatedEvent -> AccountEmailService -> POST /api/v1/auth/verify-email) e libera login apenas após verify-email (PENDING -> ACTIVE)." - criteria SIGNUP-01, SIGNUP-03, SIGNUP-11, VERIFY-01; Assumptions (DTO `400`, `503` Argon2/HIBP, role `BASIC`)
- Q2 Anti-enumeração no cadastro público: "Sim: sempre retorna 202 Accepted com resposta genérica (sem devolver userId nem 409 Conflict) e tempo equivalente na fila Argon2. E-mail novo cria conta e envia verificação; e-mail de conta ativa já existente envia e-mail discreto avisando que já existe cadastro com o caminho para recuperar a senha (sem alterar a conta); conta INACTIVE ou soft-deleted não é alterada nem reativada e recebe o mesmo 202." - criteria SIGNUP-03, SIGNUP-07, SIGNUP-09, SIGNUP-10; Assumptions (conta `PENDING` existente -> reenvio `202`)
- Q3 Provedor de e-mail e bloqueio de MAIL_DRIVER=log em produção: "Mudou - Resend único provedor real: SEM driver SMTP, SEM nodemailer e SEM Mailpit. MAIL_DRIVER permanece apenas log (dev/testes) e resend (produção). O bloqueio de MAIL_DRIVER=log em NODE_ENV=production é condicional: no boot recusa subir se qualquer função que envia e-mail estiver ligada (cadastro público, confirmação de e-mail ou reset de senha); em runtime a API recusa ligar qualquer uma dessas funções enquanto NODE_ENV=production e MAIL_DRIVER=log; quando nenhuma estiver ligada, o app sobe normalmente." - criteria MAIL-07, MAILGUARD-01, MAILGUARD-02, MAILGUARD-03; Out of Scope (SMTP/nodemailer/Mailpit)
- Q4 Templates HTML+texto e retry no ResendMailer: "Sim: MailMessage na porta MAILER passa a aceitar html?: string opcional + text: string obrigatório (retrocompatível) nos drivers log e resend, com templates limpos HTML + texto (verificação, reset e aviso de conta existente). ResendMailer adiciona até 2 retentativas (máx. 3 tentativas no total) com backoff curto apenas em falhas transitórias (429, 5xx, timeout, erro de rede) e nunca em 4xx definitivos (400/401/403/422). Sem fila persistente e sem outbox." - criteria MAIL-01, MAIL-02, MAIL-03, MAIL-04, MAIL-05; Out of Scope (fila persistente/outbox); Assumptions (backoff curto)
- Q5 Rate limit por IP e por e-mail normalizado + providers: "Sim: rate limit por IP (5 req / 15 min, padrão AccountThrottle) no signup + limite por e-mail normalizado (3 envios / 15 min nos fluxos de conta: cadastro/aviso, reenvio de verificação e esqueci minha senha - avançando no débito #162). Expor publicSignup: boolean em GET /api/v1/auth/providers. Quando CACHE_ENABLED=true usa contador distribuído no Redis; quando CACHE_ENABLED=false faz fallback automático para contador em memória local por instância (mesmo padrão do RedisThrottlerStorage -> memória local), sem falhar nem desligar a proteção." - criteria SIGNUP-02, RL-01, RL-02, RL-03; Assumptions (chave SHA-256 do e-mail)
- Alinhamento paralelo 1 (Feature Flags): "As flags de funcionalidade ficam no Postgres, alteráveis pela API sem reiniciar, com valor inicial vindo do .env; flag desligada = 404, fora do Swagger e sem efeitos colaterais; confirmação de e-mail tem flag própria (AUTH_EMAIL_VERIFICATION_ENABLED). A flag AUTH_PUBLIC_SIGNUP_ENABLED segue esse contrato." - criteria SIGNUP-01, MAILGUARD-01, MAILGUARD-02; Out of Scope (mecânica interna de Feature Flags)
- Alinhamento paralelo 2 (Log de Auditoria): "Os eventos de cadastro público e de verificação de e-mail devem emitir eventos de domínio consumíveis pelo SPEC paralelo de log de auditoria." - criteria SIGNUP-03, VERIFY-01; Out of Scope (mecânica interna de Log de Auditoria)

## Implicit-Requirement Dimensions

| Dimension | Resolution |
| --- | --- |
| Input validation & bounds | `SIGNUP-04`, `SIGNUP-05` (`name` 3..100, `email` trim+lowercase+válido, `password` pela `PasswordPolicy`, campos privilegiados bloqueados) |
| Failure / partial-failure states | `SIGNUP-06`, `MAIL-05` (falha de envio não desfaz usuário nem vaza erro; `503` em Argon2/HIBP) |
| Idempotency / retry / duplicate handling | `SIGNUP-07`, `SIGNUP-08`, `SIGNUP-09`, `MAIL-03`, `MAIL-04` (mesmo `202`, até 2 retries transitórios, zero retry em `4xx` definitivo) |
| Auth boundaries & rate limits | `SIGNUP-01`, `RL-01`, `RL-02`, `RL-03` (`@Public()` atrás de flag, 5 req/15m por IP, 3 envios/15m por e-mail, fallback Redis -> memória) |
| Concurrency / ordering | `SIGNUP-10` (constraint única `@unique` em `email` garante criação única em corrida simultânea, sem `409`/`500`) |
| Data lifecycle / expiry | `VERIFY-02` (token opaco SHA-256 de uso único com TTL padrão `12h`, limpo pelo `AuthCleanupService`) |
| Observability | `MAIL-06`, `VERIFY-03`, `SIGNUP-03`, `VERIFY-01` (sem PII/tokens/chaves em logs; eventos de domínio para auditoria) |
| External-dependency failure | `SIGNUP-06`, `MAIL-03`, `MAIL-04`, `MAIL-05` (Resend e HIBP com timeout e fallback/erro controlado) |
| State-transition integrity | `SIGNUP-09`, `SIGNUP-11`, `VERIFY-01`, `VERIFY-02` (`PENDING -> ACTIVE` apenas via verificação; `INACTIVE`/soft-deleted nunca reativados) |

---

## User Stories

### P1: Cadastro público atrás de feature flag com anti-enumeração ⭐ MVP

**User Story**: Como visitante, quero criar minha conta por `POST /api/v1/auth/register` quando o cadastro público estiver habilitado, sem expor quais e-mails já existem no sistema.

**Why P1**: É o núcleo funcional da feature de cadastro público seguro.

**Acceptance Criteria**:

1. **SIGNUP-01** WHERE `AUTH_PUBLIC_SIGNUP_ENABLED` está desligada (valor padrão `false`) the system SHALL responder `404` em `POST /api/v1/auth/register`, omitir a rota do Swagger e não executar criação de usuário nem envio de e-mail, seguindo o contrato do SPEC paralelo de Feature Flags.
2. **SIGNUP-02** WHEN um cliente chama `GET /api/v1/auth/providers` THEN the system SHALL incluir o campo `publicSignup: boolean` refletindo o estado efetivo da flag `AUTH_PUBLIC_SIGNUP_ENABLED`.
3. **SIGNUP-03** WHEN `POST /api/v1/auth/register` recebe dados válidos para um e-mail inédito THEN the system SHALL validar a senha via `PasswordPolicy`, gerar o hash na fila Argon2, criar `User` com `status: PENDING` e papel `BASIC`, emitir `UserCreatedEvent` e o evento de domínio consumível pelo log de auditoria, e responder `202 Accepted` com mensagem genérica sem `userId` nem `409 Conflict`.
4. **SIGNUP-04** The system SHALL ignorar ou recusar quaisquer campos privilegiados (`role`, `roles`, `permissions`, `status`, `emailVerifiedAt`) no body de `POST /api/v1/auth/register`, garantindo que toda conta criada nasça `PENDING` com privilégio mínimo `BASIC`.
5. **SIGNUP-05** IF `POST /api/v1/auth/register` recebe payload inválido (`name` fora de 3..100 caracteres, `email` inválido ou >254 chars, ou `password` recusada pela `PasswordPolicy`) THEN the system SHALL responder `400` antes de consultar existência da conta ou consumir cota de envio de e-mail.
6. **SIGNUP-06** IF a fila do Argon2 está cheia ou o HIBP falha em modo fail-closed durante o cadastro THEN the system SHALL responder `503` com header `Retry-After`, sem criar usuário nem enviar e-mail.
7. **SIGNUP-07** WHEN `POST /api/v1/auth/register` recebe um e-mail pertencente a uma conta `ACTIVE` existente THEN the system SHALL não alterar a conta, aguardar tempo equivalente na fila Argon2, disparar um e-mail discreto informando que já existe cadastro com o caminho para recuperar a senha (respeitando o limite por e-mail) e responder o mesmo `202 Accepted` genérico.
8. **SIGNUP-08** WHEN `POST /api/v1/auth/register` recebe um e-mail pertencente a uma conta `PENDING` existente THEN the system SHALL não alterar senha nem status, aguardar tempo equivalente na fila Argon2, disparar reenvio do e-mail de verificação (respeitando o limite por e-mail) e responder o mesmo `202 Accepted` genérico.
9. **SIGNUP-09** WHEN `POST /api/v1/auth/register` recebe um e-mail pertencente a uma conta `INACTIVE` ou soft-deleted (`deletedAt != null`) THEN the system SHALL não alterar nem reativar a conta, aguardar tempo equivalente na fila Argon2, não enviar e-mail e responder o mesmo `202 Accepted` genérico.
10. **SIGNUP-10** IF duas requisições simultâneas de `POST /api/v1/auth/register` usam o mesmo e-mail inédito THEN the system SHALL criar apenas um registro (garantido pela constraint única de `email`), tratar o conflito sem responder `409` nem `500`, e retornar o mesmo `202 Accepted` genérico para ambas.
11. **SIGNUP-11** WHILE uma conta recém-cadastrada está com `status: PENDING` the system SHALL recusar `POST /api/v1/auth/login` com `403` até que a verificação de e-mail altere o status para `ACTIVE`.

**Independent Test**: Com `AUTH_PUBLIC_SIGNUP_ENABLED=false` validar `404` e ausência no Swagger; com `true`, cadastrar e-mail inédito (`202`, `PENDING`, papel `BASIC`, login `403`), repetir com e-mail ativo/pendente/inativo/soft-deleted (sempre mesmo `202` sem `409`) e testar body com `role: "ADMIN"`.

---

### P1: Envio resiliente de e-mail (HTML + texto) via Resend ⭐ MVP

**User Story**: Como operador do sistema, quero que os e-mails de conta sejam enviados em HTML + texto pelo Resend com retentativas apenas em falhas transitórias e sem expor dados sensíveis em logs.

**Why P1**: O cadastro público e a recuperação de conta dependem de entrega confiável em produção.

**Acceptance Criteria**:

1. **MAIL-01** The system SHALL aceitar `html?: string` opcional junto de `text: string` obrigatório em `MailMessage` na porta `MAILER`, preservando retrocompatibilidade tanto no `LogMailer` quanto no `ResendMailer`.
2. **MAIL-02** The system SHALL gerar conteúdo `text` e `html` limpos para os e-mails de verificação de e-mail, reset de senha e aviso de conta já existente.
3. **MAIL-03** WHERE `MAIL_DRIVER=resend`, IF o envio ao Resend falha com erro transitório (`429`, `5xx`, timeout de 10s ou erro de rede) THEN `ResendMailer` SHALL executar até 2 retentativas (máximo de 3 tentativas no total) com backoff curto antes de lançar erro.
4. **MAIL-04** IF o Resend retorna resposta `4xx` definitiva (`400`, `401`, `403`, `422`) THEN `ResendMailer` SHALL não executar retry e lançar erro imediatamente.
5. **MAIL-05** IF todas as tentativas de envio de e-mail falham THEN `AccountEmailService` SHALL capturar o erro, registrar log de erro sem token bruto, senha, e-mail completo ou `RESEND_API_KEY`, manter a resposta `202` ao cliente e não desfazer a criação do usuário.
6. **MAIL-06** WHILE `NODE_ENV=production` e `MAIL_DRIVER=log` the system SHALL omitir `text` e `html` no log do `LogMailer`, registrando apenas metadados seguros (`from`, `to` mascarado e `subject`).
7. **MAIL-07** The system SHALL manter `MAIL_DRIVER` restrito aos valores `'log'` e `'resend'`, sem adicionar driver SMTP, `nodemailer` ou Mailpit.

**Independent Test**: Testes unitários de `ResendMailer` simulando `429`/`503`/timeout (3 tentativas), `422` (1 tentativa) e payload com `html`; teste de `LogMailer` em `production` garantindo ausência de `text`/`html`.

---

### P1: Bloqueio condicional de `MAIL_DRIVER=log` em produção ⭐ MVP

**User Story**: Como responsável por produção, quero impedir que funções que enviam e-mail fiquem ligadas em produção com `MAIL_DRIVER=log`, evitando falhas silenciosas.

**Why P1**: Fecha o débito `#165` respeitando o uso condicional do template em produção sem envio de e-mail.

**Acceptance Criteria**:

1. **MAILGUARD-01** IF o app inicia com `NODE_ENV=production`, `MAIL_DRIVER=log` e qualquer função que envia e-mail está ligada (cadastro público, confirmação de e-mail `AUTH_EMAIL_VERIFICATION_ENABLED` ou reset de senha) THEN the system SHALL recusar o boot com mensagem de erro explícita.
2. **MAILGUARD-02** WHILE `NODE_ENV=production` e `MAIL_DRIVER=log`, IF uma chamada em runtime tenta ligar qualquer função que envia e-mail (cadastro público, confirmação de e-mail ou reset de senha) THEN the system SHALL recusar a alteração com erro explícito sem ativar a flag.
3. **MAILGUARD-03** WHERE `NODE_ENV=production` e `MAIL_DRIVER=log`, WHEN todas as funções que enviam e-mail estão desligadas THEN the system SHALL iniciar normalmente sem erro.

**Independent Test**: E2E de boot em `NODE_ENV=production` + `MAIL_DRIVER=log` com cada função ligada (recusa), com todas desligadas (sobe), e tentativa de ativação em runtime (recusada).

---

### P1: Rate limit por IP e por e-mail normalizado ⭐ MVP

**User Story**: Como operador do sistema, quero limitar tentativas por IP e envios por e-mail normalizado com suporte a múltiplas réplicas (Redis) e fallback local em memória quando o cache estiver desligado.

**Why P1**: Evita spam em caixas de entrada de usuários a partir de múltiplos IPs (débito `#162`).

**Acceptance Criteria**:

1. **RL-01** IF um mesmo IP excede `5` requisições em `15 min` em `POST /api/v1/auth/register` THEN the system SHALL responder `429` com header `Retry-After` (seguindo `AccountThrottle`).
2. **RL-02** IF um mesmo e-mail normalizado excede `3` envios em `15 min` somando os fluxos de conta (cadastro/aviso de conta existente, reenvio de verificação e esqueci minha senha) THEN the system SHALL suprimir o envio adicional mantendo a mesma resposta `202 Accepted` genérica sem revelar que o limite por e-mail foi atingido.
3. **RL-03** WHERE `CACHE_ENABLED=true` the system SHALL contabilizar o limite por e-mail normalizado no Redis; WHERE `CACHE_ENABLED=false` (ou Redis indisponível) the system SHALL fazer fallback automático para contador em memória local por instância (no mesmo padrão do `RedisThrottlerStorage` em `src/core/cache/redis-throttler.storage.ts`) sem falhar nem desligar a proteção.

**Independent Test**: Enviar 6 cadastros do mesmo IP (`429` no 6º); enviar 4 solicitações de IPs diferentes para o mesmo e-mail (4º suprime envio mantendo `202`), testando tanto com `CACHE_ENABLED=true` quanto com `CACHE_ENABLED=false`.

---

### P1: Verificação de e-mail, transição de estado e auditoria ⭐ MVP

**User Story**: Como usuário recém-cadastrado, quero confirmar meu e-mail pelo token recebido para ativar minha conta (`PENDING -> ACTIVE`) com registro de evento para auditoria e sem vazamento de segredos.

**Why P1**: Completa o ciclo ponta a ponta do cadastro público até o primeiro login.

**Acceptance Criteria**:

1. **VERIFY-01** WHEN `POST /api/v1/auth/verify-email` recebe um token válido THEN the system SHALL marcar o token como usado de forma atômica, gravar `emailVerifiedAt`, transitar `PENDING` para `ACTIVE` (mantendo `INACTIVE` inalterado), emitir evento de domínio consumível pelo log de auditoria e responder `204`.
2. **VERIFY-02** IF `POST /api/v1/auth/verify-email` recebe token ausente, inválido, expirado (TTL padrão `12h`) ou já usado THEN the system SHALL responder `400` sem alterar o usuário.
3. **VERIFY-03** The system SHALL nunca registrar tokens brutos, senhas ou `RESEND_API_KEY` em logs, traces ou respostas HTTP nos fluxos de cadastro, reenvio, reset e verificação de e-mail.

**Independent Test**: Reaproveitar o token emitido pelo cadastro em `POST /api/v1/auth/verify-email` (`204`, `ACTIVE`, evento de auditoria emitido, login passa a retornar `200`) e validar reuso/expiração (`400`) e ausência de segredos nos logs.

---

## Sources

- `.specs/features/auth-password-reset-email-verification/spec.md` - Decisões L2 já aprovadas (Resend, TTL 12h/30m, `AccountThrottle` 5/15m, `PENDING -> ACTIVE`, `INACTIVE` preservado).
- `.specs/STATE.md` - AD-007 (lockout e delay Argon2), AD-008 (`PasswordPolicy`), AD-009 (`account_tokens` e `MAILER`), AD-010 (feature flags estritas e `providers`).
- `docs/technical-debt.md` - Débitos `#162` (rate limit por e-mail) e `#165` (`MAIL_DRIVER=log` em produção).
- `src/core/infrastructure/mail/resend.mailer.spec.ts` - Evidência de contrato do `ResendMailer` e timeout de 10s.
- `https://resend.com/docs/api-reference/emails/send-email` - Contrato oficial da API HTTP do Resend (`from`, `to`, `subject`, `text`, `html`).
- `src/core/cache/redis-throttler.storage.ts` - Padrão existente de fallback Redis -> memória local.
