# Autenticação e Autorização (IAM)

## Visão Geral

Este guia explica a implementação de **Identity & Access Management (IAM)** baseada em **JWT** utilizada no template NestJS. A camada de segurança segue o princípio **"Secure by Default"** (Seguro por Padrão) – todas as rotas são protegidas, a menos que sejam explicitamente marcadas como públicas.

## Componentes Principais

| Componente | Finalidade |
|------------|------------|
| `JwtStrategy` | Configura a estratégia `passport-jwt`, extrai o token do cabeçalho e valida a assinatura. Extrai dinamicamente **Roles** e **Permissões** usando caminhos definidos em variáveis de ambiente. |
| `JwtAuthGuard` | Guarda global (`APP_GUARD`) que delega a autenticação para a `JwtStrategy`. Rejeita requisições sem um token válido (401). |
| `PolicyGuard` | Guarda global (`APP_GUARD`) que implementa **Autorização Híbrida (lógica OR)**. Garante acesso se o usuário tiver a Role **OU** as Permissões exigidas. |
| `ApiKeyGuard` | Guarda global (`APP_GUARD`) que confere o header `x-api-key` nas rotas marcadas com `@ApiKey(envVar)`. Ignora as demais rotas. |
| `RolesGuard` | Guarda local para uso manual. Verifica as **roles** exigidas. Útil para forçar lógica **AND** estrita. |
| `PermissionsGuard`| Guarda local para uso manual. Verifica **permissões/scopes** granulares. Útil para forçar lógica **AND** estrita. |
| Decorators | `@Public()` – marca uma rota como pública. `@Roles(...roles)` – declara roles exigidas. `@Permissions(...perms)` – declara permissões exigidas. `@CurrentUser()` – injeta a sessão do usuário. |
| `AuthModule` | Fica em `src/auth`. Registra a estratégia e as guardas globais, então os outros módulos não o importam: usam só os decorators de `src/core/auth/decorators`. |

## Configuração

1. **Variáveis de Ambiente** – adicione as chaves ao seu arquivo `.env`:
   ```bash
   JWT_SECRET=my-super-secret-jwt-key-for-local-dev-123
   # Opcional: ajuste os caminhos baseados no seu Provedor de Identidade (ex: Microsoft, Google)
   AUTH_ROLES_CLAIM_PATH=roles
   AUTH_PERMISSIONS_CLAIM_PATH=permissions
   # Opcional: duração dos tokens, inteiro positivo e unidade (s, m, h, d).
   # Define o exp do JWT, a expiração da sessão/refresh token, os cookies e as
   # entradas da blacklist; o refresh token precisa durar mais que o access token
   AUTH_ACCESS_TOKEN_TTL=15m
   AUTH_REFRESH_TOKEN_TTL=7d
   # Opcional: devolve e aceita o refresh token no body (veja abaixo)
   AUTH_REFRESH_TOKEN_IN_BODY=false
   # Opcional: bloqueio por conta e atraso da recusa sem hash (veja abaixo)
   AUTH_LOCKOUT_MAX_ATTEMPTS=5
   AUTH_LOCKOUT_WINDOW=15m
   AUTH_LOCKOUT_BASE_DURATION=1m
   AUTH_LOCKOUT_MAX_DURATION=15m
   AUTH_LOGIN_REJECT_DELAY_MS=12
   ```
2. **Módulo de Autenticação** (`src/auth/auth.module.ts`):
   ```typescript
   @Module({
     providers: [
       { provide: APP_GUARD, useClass: JwtAuthGuard },
       { provide: APP_GUARD, useClass: PolicyGuard },
       { provide: APP_GUARD, useClass: ApiKeyGuard },
       JwtStrategy,
       // …
     ],
   })
   export class AuthModule {}
   ```
   As guardas são anexadas globalmente via `APP_GUARD`, portanto você não precisa adicioná-las manualmente em cada controller. Elas rodam nesta ordem: `CustomThrottlerGuard` (registrada em `src/app.module.ts`), `JwtAuthGuard`, `PolicyGuard`, `ApiKeyGuard`.
3. **Protegendo Rotas** – por padrão, todas as rotas exigem autenticação.
   ```typescript
   @Get('auth/sessions')
   getSessions() { … }              // Exige um JWT válido

   @ApiKey('HEALTH_API_KEY')
   @Get('health/integrations')
   getIntegrations() { … }          // Exige o header x-api-key

   @Public()
   @Get('health')
   getHealth() { … }                // Endpoint público

   @Roles('ADMIN')
   @Get('admin')
   getAdminData() { … }             // Exige JWT + role ADMIN

   @Permissions('reports:view')
   @Get('reports')
   getReports() { … }               // Exige JWT + permissão 'reports:view'

   @Roles('MANAGER')
   @Permissions('billing:write')
   @Patch('billing')
   updateBilling() { … }            // Exige JWT + (role MANAGER OU permissão 'billing:write') - Padrão do PolicyGuard

   // Para lógica AND estrita (Role E Permissão), adicione as guardas locais (o PolicyGuard global ainda roda antes):
   @Roles('MANAGER')
   @Permissions('billing:write')
   @UseGuards(RolesGuard, PermissionsGuard)
   @Patch('critical-billing')
   criticalUpdate() { … }           // Exige JWT + role MANAGER E permissão 'billing:write'
   ```

   `RolesGuard` e `PermissionsGuard` são **opt-in**: só rodam onde você adicionar `@UseGuards()`. Importe só a classe da guarda; o módulo não precisa importar o `AuthModule`. Com um único decorator, o `PolicyGuard` global já dá o mesmo resultado, então use as duas juntas quando precisar de role **E** permissão. Users e core não podem importá-los (a regra de lint do ADR 0001, AD-006 bloqueia `@/auth/*` nesses módulos), então use-os em módulos de feature fora dessa cadeia.

   ```typescript
   import { RolesGuard } from '@/auth/interface/guards/roles.guard';
   import { PermissionsGuard } from '@/auth/interface/guards/permissions.guard';

   @Roles('MANAGER')
   @UseGuards(RolesGuard)
   @Get('team')
   getTeam() { … }

   @Permissions('billing:write')
   @UseGuards(PermissionsGuard)
   @Post('invoices')
   createInvoice() { … }
   ```

   `@ApiKey()` só grava metadados e depende do `ApiKeyGuard` global registrado no `AuthModule`. O `test/guard-order.e2e-spec.ts` falha se esse registro for removido ou mudar de ordem; os e2e de health e cleanup conferem o 401.

### 4. Acessando o Usuário Atual
Use o decorator `@CurrentUser()` para injetar a sessão do usuário autenticado diretamente nos métodos do seu controller.

```typescript
@Get('me')
getProfile(@CurrentUser() user: UserSession) {
  return {
    id: user.sub,
    email: user.email,
    roles: user.roles,
  };
}
```

`POST /api/v1/auth/login` não valida o formato do e-mail: e-mail mal formatado ou inexistente recebe o mesmo `401` genérico (`APP-100`, `Incorrect email or password`), e e-mail em branco recebe `400`.

### Proteções de Produção

Com `NODE_ENV=production`, ou com `NODE_ENV` ausente (só `development` ou `test` explícitos pulam as checagens), a aplicação não sobe (validação do ambiente em `src/core/config/env.schema.ts`) quando:
- `JWT_SECRET` tem menos de 32 caracteres não brancos ou é um valor publicado no repositório (`.env.example`, `test/.env.e2e`, CI);
- `CLEANUP_API_KEY` ou `HEALTH_API_KEY` é um dos valores de exemplo;
- `ALLOWED_ORIGINS` está ausente, vazio ou contém `*`: liste as origens permitidas (itens vazios, como uma vírgula no fim, são ignorados).

Com `NODE_ENV` ausente, o erro também avisa; use `NODE_ENV=development` para rodar localmente.

`npx prisma db seed` cria `admin@admin.com` com `SEED_ADMIN_PASSWORD` (padrão `admin123`, para desenvolvimento local). Com `NODE_ENV=production` ele para antes de conectar, a menos que `SEED_ADMIN_PASSWORD` tenha outro valor. Um seed rodado em outro lugar (laptop, CI) ainda cria o admin com `admin123`, e rodar o seed de novo nunca troca uma senha existente; por isso, ao subir em produção, o `DefaultAdminPasswordCheck` (`src/users/application/services`) verifica com argon2 se o `admin@admin.com` ativo, ou qualquer outro usuário ativo com o papel `ADMIN` (o admin do seed renomeado, por exemplo), aceita `admin123` e, se algum aceitar, recusa subir. Troque essa senha ou desative o usuário.

## Política de Senha

Toda definição de senha passa pela mesma `PasswordPolicy` (`src/users/application/services/password-policy.ts`): criação de usuário (`POST /api/v1/users`), troca de senha (`PATCH /api/v1/users/:id` com `password`) e o reset de senha (`POST /api/v1/auth/reset-password`, pelo `USER_ACCOUNT_WRITER`, com o e-mail e o nome atuais do usuário) e qualquer fluxo novo que defina senha (a `PasswordPolicy` é exportada pelo `UsersModule`; chame `assertAcceptable(senha, { email, name })` antes do hash). As regras seguem o NIST SP 800-63B:

- tamanho entre `PASSWORD_MIN_LENGTH` (padrão `8`; o NIST rev. 4 pede `15` quando a senha é o único fator, ajuste se for o caso) e `PASSWORD_MAX_LENGTH` (padrão `64`), contado em code points Unicode (um emoji vale 1);
- sem regra de composição (maiúscula, dígito, símbolo); espaços valem;
- não pode ser igual, sem diferenciar maiúsculas e ignorando espaços nas pontas, ao e-mail, à parte antes do `@` ou ao nome; na troca vale o nome/e-mail que o usuário terá depois do `PATCH`;
- não pode aparecer no Have I Been Pwned (Pwned Passwords).

A consulta ao HIBP usa k-anonymity: o SHA-1 da senha é calculado localmente, só os 5 primeiros caracteres hex vão para `https://api.pwnedpasswords.com/range/{prefixo}` (com `Add-Padding: true`) e o sufixo é comparado na aplicação. As regras locais rodam antes, então senha curta ou igual ao e-mail nunca gera chamada.

| Variável | Padrão | Efeito |
|---|---|---|
| `PASSWORD_MIN_LENGTH` | `8` | 8 a 64 |
| `PASSWORD_MAX_LENGTH` | `64` | até 1024; não pode ser menor que o mínimo |
| `PASSWORD_BREACH_CHECK_ENABLED` | `true` | `false` não faz nenhuma chamada de rede |
| `PASSWORD_BREACH_CHECK_TIMEOUT_MS` | `1500` | prazo da chamada ao HIBP |
| `PASSWORD_BREACH_CHECK_FAIL_OPEN` | `true` | HIBP fora, lento ou com resposta não-2xx: `true` aceita a senha e loga `warn` (sem senha, hash nem prefixo); `false` responde `503` |

Erros: `400` com `APP-300` e uma mensagem por regra (`Password must be at least 8 characters`, `Password must be at most 64 characters`, `Password must not match your email or name`, `This password has appeared in a data breach; choose a different one`; a contagem de vazamentos nunca é revelada). Com fail-closed, `503` `APP-004` (`Password breach check unavailable; try again later`). A política vale só quando uma senha é definida: senhas antigas continuam entrando no login. O seed (`prisma/seed.ts`) valida `SEED_ADMIN_PASSWORD` (ou `admin123`) com a mesma política e as mesmas variáveis `PASSWORD_*`, e falha com `Refusing to seed admin@admin.com: <motivo>` se ela for recusada; com o HIBP ligado (padrão quando a variável não existe), `admin123` é recusada por estar vazada, por isso o `.env.example` desliga a checagem. `PATCH` com `password` vazio recebe `400`. Os testes nunca chamam o HIBP real (`test/.env.e2e` e `vitest.setup.ts` desligam a checagem; `test/password-policy.e2e-spec.ts` substitui o `fetch`).

## Revogação de Sessões ao Trocar Credenciais

Trocar a senha de um usuário ou tirá-lo de `ACTIVE` (`PATCH /api/v1/users/:id` com `password`, ou `status` `INACTIVE`/`PENDING`) encerra todas as sessões que ele tinha: o `UpdateUserUseCase` publica `users.user.credentials-changed` depois do update, e o `UserCredentialsChangedListener` do Auth roda o `LogoutAllUseCase` (blacklist do `jti` atual e do `sid` de cada sessão, revogação dos refresh tokens e das sessões). Os access e refresh tokens antigos recebem `401` na hora. Se a revogação falhar, a requisição também falha, e o mesmo `PATCH` pode ser repetido. Excluir o usuário faz o mesmo via `users.user.deleted`. Reapresentar um refresh token de uma sessão revogada (logout, troca de senha, desativação, evicção) recebe `401` sem a cascata da detecção de reuso, então quem guarda um token antigo não consegue deslogar o usuário das sessões abertas depois; um token rotacionado reusado com a sessão ainda ativa continua revogando todas as sessões do usuário.

## Reset de Senha e Verificação de E-mail

Rotas públicas em `AccountController` (`src/auth/interface/controllers`). Os links levam um token opaco de 32 bytes em hex; o banco (`auth.account_tokens`) guarda só o SHA-256. Cada token tem uso único (consumo atômico: de duas chamadas com o mesmo token só uma passa), um novo token invalida os anteriores do mesmo tipo e o job de limpeza do auth apaga os expirados e usados.

| Rota | Resposta | Efeito |
|---|---|---|
| `POST /api/v1/auth/forgot-password` `{ email }` | `202`, sempre a mesma mensagem | Se o e-mail é de um usuário não removido (qualquer status), envia o link de `AUTH_PASSWORD_RESET_URL` com `?token=`, válido por `AUTH_PASSWORD_RESET_TOKEN_TTL` (padrão `30m`) |
| `POST /api/v1/auth/reset-password` `{ token, password }` | `204`; `400` `Invalid or expired token`; `400` da `PasswordPolicy`; `503` com `Retry-After` se a fila do argon2 estiver cheia | Troca a senha, encerra todas as sessões (como no `PATCH` de senha), grava `emailVerifiedAt` e ativa um usuário `PENDING`. A senha passa pela `PasswordPolicy` e o hash pela fila do argon2 antes de o token ser gasto: recusa da política, `503` do HIBP em fail-closed ou da fila mantêm o link válido para outra tentativa. Com sucesso, zera o bloqueio por falhas de login (`failedLoginCount`, `firstFailedAt` e `lockedUntil`), como o login com sucesso; um reset recusado não mexe nele |
| `POST /api/v1/auth/verify-email` `{ token }` | `204`, ou `400` | Grava `emailVerifiedAt` e ativa um usuário `PENDING`; um `INACTIVE` continua inativo |
| `POST /api/v1/auth/verify-email/resend` `{ email }` | `202`, sempre a mesma mensagem | Se o usuário existe e não está verificado, envia o link de `AUTH_EMAIL_VERIFICATION_URL`, válido por `AUTH_EMAIL_VERIFICATION_TOKEN_TTL` (padrão `12h`) |

- O `POST /api/v1/users` envia o e-mail de verificação ao novo usuário (`users.user.created` → `UserCreatedListener`) sem esperar o envio.
- Trocar o e-mail pelo `PATCH /api/v1/users/:id` zera `emailVerifiedAt` e, na mesma transação, apaga os tokens de reset e verificação ainda não usados: um link enviado ao endereço antigo deixa de valer. Um token sendo gerado durante a troca espera por ela (lock por usuário e `FOR SHARE`) e não é enviado ao e-mail antigo.
- `forgot-password`, `reset-password`, `verify-email` e `verify-email/resend` aceitam 5 chamadas a cada 15 min por IP (por usuário, se autenticado); depois, `429` com `Retry-After`.
- Para não revelar quais e-mails existem, `forgot-password` e o reenvio não esperam o envio, e uma falha no envio só vai para o log.
- `AUTH_REQUIRE_VERIFIED_EMAIL=true` faz o login por senha de um usuário sem `emailVerifiedAt` responder `403` `Email not verified`. Desligado por padrão. O login social não consulta essa flag: o provedor já identificou o usuário, então um usuário criado pelo Entra ID (sem `emailVerifiedAt`) entra pelo Entra mesmo com a flag ligada.

**E-mail.** O envio passa pela porta `MAILER` (`src/core/mail/mailer.port.ts`), escolhida por `MAIL_DRIVER`:

| `MAIL_DRIVER` | Adapter | Uso |
|---|---|---|
| `log` (padrão) | `LogMailer` | Dev e testes: nada sai do processo. Loga o destinatário mascarado e o assunto; fora de produção, também o corpo com o link |
| `resend` | `ResendMailer` | Produção: `POST https://api.resend.com/emails` com `RESEND_API_KEY` (obrigatória com esse driver) e remetente `MAIL_FROM`, num domínio verificado no Resend |

## Transporte do Refresh Token

`POST /api/v1/auth/login` e `POST /api/v1/auth/refresh` gravam dois cookies `HttpOnly`: `accessToken` e `refreshToken` (este com `Path=/api/v1/auth`, então o navegador só o envia às rotas de auth).

| `AUTH_REFRESH_TOKEN_IN_BODY` | Body da resposta de login/refresh | Onde refresh/logout leem o refresh token |
|---|---|---|
| `false` (padrão) | `{ accessToken }` | só o cookie `refreshToken`; um `refreshToken` no body é ignorado |
| `true` | `{ accessToken, refreshToken }` | `refreshToken` no body, depois o cookie |

Deixe desligado para navegadores: um refresh token legível por JavaScript perde a proteção do cookie `HttpOnly`, e ignorar o body com a flag desligada mantém essa porta fechada (um token roubado também não pode ser reenviado pelo body). Ligue só para clientes que não guardam cookies (por exemplo apps mobile nativos), que passam a guardar o token. Só a string `true` (qualquer caixa) liga; `false` ou ausente mantém desligado.

```bash
# Navegador (padrão): o cookie jar carrega o refresh token
curl -c jar -b jar -X POST http://localhost:3000/api/v1/auth/login \
  -H 'Content-Type: application/json' -d '{"email":"admin@example.com","password":"..."}'
curl -c jar -b jar -X POST http://localhost:3000/api/v1/auth/refresh
```

## Bloqueio por Conta (Lockout)

Além do throttler por IP, o login conta as falhas de senha por conta em `auth.users` (`failedLoginCount`, `firstFailedAt`, `lockedUntil`), então muitos IPs não conseguem testar senhas de uma mesma conta sem limite:

- `AUTH_LOCKOUT_MAX_ATTEMPTS` (padrão `5`) senhas erradas dentro de `AUTH_LOCKOUT_WINDOW` (padrão `15m`, contado da primeira falha) bloqueiam a conta por `AUTH_LOCKOUT_BASE_DURATION` (padrão `1m`).
- Cada falha depois de um bloqueio (dentro da janela, que recomeça no fim do bloqueio) dobra a duração (1m, 2m, 4m...), até `AUTH_LOCKOUT_MAX_DURATION` (padrão `15m`, nunca menor que a base).
- Cada falha é um único `UPDATE ... RETURNING` na linha do usuário: falhas simultâneas esperam o lock da linha e todas são contadas.
- Durante o bloqueio, qualquer login (inclusive com a senha certa) recebe o mesmo `401 Incorrect email or password` da senha errada, sem verificar o hash, e não conta como falha.
- O login com sucesso zera as três colunas. Usuário inativo com a senha certa (`403`) não conta. O login social não consulta nem conta o bloqueio.
- Tentativas recusadas pelo bloqueio vão para `auth.login_audits` com status `LOCKED` e o `userId`; a falha que inicia um bloqueio gera um log `warn` com o `userId` e o `lockedUntil`, sem o e-mail.

### Atraso no lugar do hash falso

E-mail inexistente e conta bloqueada não rodam argon2: a resposta sai, por `setTimeout`, depois de `max(AUTH_LOGIN_REJECT_DELAY_MS, EMA)` mais até 10% aleatórios. Essa espera roda dentro da fila do argon2 (`PasswordHasher.runInQueue`, veja [Custo do argon2 e Saturação do Login](#custo-do-argon2-e-saturação-do-login)): espera a mesma fila, ocupa o slot pelo tempo de uma verificação e recebe o mesmo `503` quando a fila está cheia, então sob carga a recusa direta não se distingue de uma conta real. Senha errada numa conta existente continua verificando o hash real.

A EMA (`LoginRejectDelay`, `src/auth/application/services/login-reject-delay.service.ts`) é a média móvel exponencial (alpha 0,1), em memória por instância, do tempo de cada `argon2.verify` real, medido dentro do slot da fila (sem a espera na fila, que sob carga inflaria a média): senhas erradas e logins com sucesso, sem hash extra. No boot um único hash de uma senha aleatória, com os parâmetros atuais, dá o valor inicial. Uma amostra acima de 5x a EMA (pausa de GC) é descartada; a 3ª seguida é aceita, para a EMA voltar a subir se o valor inicial foi baixo demais. `AUTH_LOGIN_REJECT_DELAY_MS` (padrão `12`) é só o piso. Nos testes o piso é `0` (`test/.env.e2e`) e o serviço é testado com fake timers e relógio simulado.

O piso padrão vem da medição do `argon2.verify` com os parâmetros anteriores (`m=65536,t=3,p=4`), 40 rodadas após aquecimento; com os atuais (m=19456, t=2, p=1) o argon2 custa menos e a EMA acompanha sozinha (medição abaixo):

| Ambiente | p50 | p90 | máx. |
| --- | --- | --- | --- |
| Apple M5, host | 18,5 ms | 19,9 ms | 24,1 ms |
| Apple M5, Docker `node:26-alpine` | 18,4 ms | 19,1 ms | 22,6 ms |
| Apple M5, Docker `node:26-alpine` com `--cpus=1` | 99,9 ms | 103,6 ms | 106,3 ms |

Ponta a ponta com o atraso adaptativo (M5 com carga de fundo, Postgres local, 200 amostras intercaladas; a EMA no app ficou em ~47 ms):

| Piso | Senha errada p50 / p95 | E-mail inexistente p50 / p95 | Conta bloqueada p50 / p95 |
| --- | --- | --- | --- |
| 18 ms | 62,7 / 71,1 ms | 57,2 / 63,1 ms | 61,3 / 67,4 ms |
| 0 ms | 58,1 / 65,4 ms | 53,1 / 57,4 ms | 56,5 / 61,3 ms |

A EMA cobre só o argon2: as consultas do lockout (a checagem do bloqueio e o `UPDATE` da contagem, que o e-mail inexistente não faz) deixam ~4–5 ms de diferença, mensurável com dezenas de amostras. O throttler por IP e o próprio bloqueio limitam o número de amostras por conta.

Com os parâmetros atuais (imagem de produção, `--cpus 2`, Postgres e Redis descartáveis, sem carga, 200 amostras intercaladas de cada; `argon2.verify` p50 13,3 ms no container) o piso padrão passou a `12`, logo abaixo do `verify`, para a EMA decidir:

| Piso | Senha errada p50 / p95 | E-mail inexistente p50 / p95 | Conta bloqueada p50 / p95 |
| --- | --- | --- | --- |
| 18 ms (anterior) | 19,5 / 23,8 ms | 23,1 / 26,1 ms | 23,5 / 26,3 ms |
| 12 ms (padrão) | 18,0 / 21,5 ms | 19,7 / 22,8 ms | 20,0 / 23,5 ms |
| 0 ms | 18,0 / 21,9 ms | 19,7 / 22,4 ms | 19,6 / 23,0 ms |

Com o piso antigo de 18 ms, acima do argon2 novo, a recusa direta ficava ~3,6 ms mais lenta que a senha errada; com 12 ms a diferença é ~1,7 ms (os até 10% aleatórios e o `UPDATE` do lockout).

## Login Social (OIDC)

Login com **Google** (contas pessoais), **Google Workspace** (restrito por domínio), **Apple** e **Microsoft Entra ID** (single e multi-tenant), via authorization code + PKCE (S256) + `state` + `nonce` com a biblioteca `openid-client`. O login social termina no `SessionOpenerService`, com as mesmas regras do login por senha: abre a sessão dentro de `AUTH_MAX_ACTIVE_SESSIONS`, grava os mesmos cookies `accessToken`/`refreshToken`, registra a auditoria e funciona igual com refresh, logout e `GET /api/v1/auth/sessions`. Especificação completa em `.specs/features/auth-oidc-social-login/`.

### Feature flags por tipo de login

| Tipo | Flag | Padrão |
|---|---|---|
| Senha (`POST /api/v1/auth/login`) | `AUTH_PASSWORD_LOGIN_ENABLED` | `true` |
| Google | `OIDC_GOOGLE_ENABLED` | `false` |
| Google Workspace | `OIDC_GOOGLE_WORKSPACE_ENABLED` | `false` |
| Apple | `OIDC_APPLE_ENABLED` | `false` |
| Microsoft Entra ID | `OIDC_MICROSOFT_ENABLED` | `false` |

Aceitam só `true` ou `false` (qualquer caixa); outro valor (`ture`) falha no boot em vez de desligar o login em silêncio, e desligar todos ao mesmo tempo também falha no boot. Um tipo desligado responde `404`, como uma rota que não existe, e some de `GET /api/v1/auth/providers` (rota pública que lista os tipos ligados, por exemplo `{ "providers": ["password", "google"] }`). As rotas de sessão (refresh, logout, sessions) continuam com a senha desligada, e desligar um tipo não derruba as sessões já abertas por ele.

### Fluxo

1. O front manda o navegador para `GET /api/v1/auth/oidc/<provider>/authorize?redirect=/painel` (`redirect` opcional, só caminho relativo; URL absoluta, `//host` ou `\` são ignorados).
2. A API grava o cookie `oidc_tx` (`HttpOnly`, `Path=/api/v1/auth/oidc`, validade `OIDC_TRANSACTION_TTL`, padrão `10m`): um JWT com `state`, `nonce`, o `code_verifier` e um `jti`, assinado com uma chave derivada do `JWT_SECRET` (nunca vale como access token). Responde `302` para o provedor; no log de acesso, `state` e `nonce` do `Location` saem como `REDACTED`.
3. O provedor volta para `GET /api/v1/auth/oidc/<provider>/callback` (a Apple usa `POST`, `form_post`). A API apaga o `oidc_tx`, confere `state`, marca o `jti` como usado com um `INSERT` em `auth.oidc_consumed_transactions` (um segundo callback com o mesmo cookie viola a chave e recebe `invalid_state` antes de tocar o provedor; com o banco fora, o callback falha fechado, como o resto do auth), troca o `code` com o `code_verifier` e valida o ID token (assinatura pelo JWKS, `iss`, `aud`, `exp`, `nonce`).
4. Sucesso: cookies de sessão e `302` para `OIDC_SUCCESS_REDIRECT_URL` + `redirect`. Falha: `302` para `OIDC_ERROR_REDIRECT_URL?error=<código>`, com auditoria `FAILED` e log `warn` (sem tokens).

Códigos de erro: `access_denied` (usuário cancelou), `invalid_state` (cookie ausente, expirado, de outro fluxo ou repetido), `invalid_token` (troca ou ID token inválido, inclusive `code` já usado), `domain_not_allowed`, `tenant_not_allowed`, `email_not_verified`, `account_not_found`, `inactive_user`, `provider_unavailable` (discovery/JWKS/troca fora do ar ou acima de `OIDC_HTTP_TIMEOUT_MS`).

### Usuário e identidade

- Identidades externas ficam em `auth.external_identities`, únicas por (`provider`, `subject`) e uma por provedor por usuário. Com a identidade já vinculada, o login usa o usuário dela, mesmo que o e-mail tenha mudado no provedor.
- **Primeiro login**: com `OIDC_LINK_BY_EMAIL=true` (padrão), vincula ao usuário com o mesmo e-mail **só** quando o provedor afirma `email_verified` (Google, Workspace, Apple) e o e-mail prova a posse atual. No Google pessoal isso vale só para `@gmail.com`: uma conta Google pode ter qualquer endereço, verificado uma vez na criação, e quem saiu da empresa continua com ela; contas corporativas entram pelo Workspace, conferido pelo `hd`. Fora do Gmail o login Google exige `email_verified` e cria um usuário, mas nunca vincula por e-mail. Senão cria um usuário `ACTIVE`, **sem senha e sem nenhuma role ou permissão**: rotas com `@Roles`/`@Permissions` respondem `403` até um admin atribuir roles; rotas só autenticadas funcionam. Nome e avatar só são preenchidos na criação.
- **Conta criada só por identidade não confiável não recebe vínculo**: uma conta sem senha cujas identidades nunca comprovaram o e-mail (Entra, ou Google fora do Gmail) responde `account_not_found` a um login Google/Apple verificado com o mesmo e-mail. Sem isso, quem cria a conta pelo Entra com o e-mail da vítima (pre-account hijacking) receberia o login dela depois. Uma conta sem senha e sem identidade (criada por admin ou seed) continua vinculável.
- **Senha definida por admin ou pelo reset de senha** (`PATCH /api/v1/users/:id` com `password`, ou `POST /api/v1/auth/reset-password`): a conta passa a aceitar vínculo por e-mail, então as identidades que não comprovam o e-mail (Entra, Google fora do Gmail) são removidas e todas as sessões são encerradas (as sessões não guardam o método de login). Os dois caminhos publicam `UserCredentialsChangedEvent` com `passwordSet`, e o listener chama o `RemoveUntrustedIdentitiesUseCase`. O reset com sucesso também zera o bloqueio por conta.
- **`emailVerifiedAt` do usuário criado (D-13)**: gravado na criação quando o provedor comprova o e-mail (Gmail verificado, Workspace, Apple, inclusive relay); não gravado para Entra ID nem Google fora do Gmail. O vínculo a uma conta existente não altera o `emailVerifiedAt` dela.
- **Apple com e-mail de relay** (`@privaterelay.appleid.com`, "Ocultar meu e-mail"): o endereço é exclusivo do app e não prova posse de outra conta, então nunca vincula por e-mail; cria um usuário novo.
- **Entra ID nunca vincula por e-mail** (a claim `email` do Entra não é verificada, ataque nOAuth): o usuário é identificado por `<tid>:<oid>`, e um e-mail já cadastrado responde `account_not_found`.
- Usuário `INACTIVE`/`PENDING` ou excluído não entra (`inactive_user`), igual ao login por senha. Usuário criado via OIDC (sem senha) que tenta `POST /login` recebe `401`, como senha errada: espera o mesmo atraso na fila do argon2, conta para o bloqueio e não é rehashado.

### Configuração por provedor

```bash
OIDC_CALLBACK_BASE_URL=https://api.exemplo.com      # callback: <base>/api/v1/auth/oidc/<provider>/callback
OIDC_SUCCESS_REDIRECT_URL=https://app.exemplo.com/
OIDC_ERROR_REDIRECT_URL=https://app.exemplo.com/login
OIDC_GOOGLE_ENABLED=true
OIDC_GOOGLE_CLIENT_ID=...
OIDC_GOOGLE_CLIENT_SECRET=...
OIDC_GOOGLE_WORKSPACE_ENABLED=true                 # credenciais próprias
OIDC_GOOGLE_WORKSPACE_ALLOWED_DOMAINS=acme.com     # confere a claim hd; o e-mail sozinho não basta
OIDC_APPLE_ENABLED=true
OIDC_APPLE_CLIENT_ID=com.acme.web                  # Services ID
OIDC_APPLE_TEAM_ID=...
OIDC_APPLE_KEY_ID=...
OIDC_APPLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n..."  # .p8; o client_secret ES256 é gerado a cada troca
OIDC_MICROSOFT_ENABLED=true
OIDC_MICROSOFT_TENANT=organizations                # ou o GUID do tenant (single-tenant)
OIDC_MICROSOFT_ALLOWED_TENANT_IDS=<tid>,<tid>      # obrigatório no multi-tenant; * libera qualquer tenant
```

A Apple exige HTTPS e recebe o cookie `oidc_tx` como `SameSite=None; Secure`, porque posta o callback a partir do próprio site. Contas Microsoft pessoais (`consumers`) são recusadas, e `OIDC_MICROSOFT_TENANT` só aceita o GUID do tenant, `organizations` ou `common`: qualquer outro valor (inclusive o domínio `contoso.onmicrosoft.com`) falha no boot.

O `state` de uso único fica no Postgres, então o login social não depende do Redis (`CACHE_ENABLED` pode ficar `false`). As linhas vencidas (`expiresAt` = uso + `OIDC_TRANSACTION_TTL`) são apagadas pelo job de limpeza do auth, junto com a blacklist. O discovery de cada provedor só roda no primeiro login dele: a API sobe sem rede externa.

## Retenção da Auditoria de Login

Cada tentativa de login grava uma linha em `auth.login_audits` com o IP e o User-Agent, que são dados pessoais. O `PrismaLoginAuditRepository` está entre os `CLEANABLE_TOKEN_REPOSITORIES`, então o job de limpeza do auth (o scheduler e o `POST /api/v1/auth/cleanup`) apaga as tentativas com mais de `LOGIN_AUDIT_RETENTION_DAYS` dias (padrão `90`, inteiro positivo). Aumente o valor se uma investigação ou uma regra legal exigir um histórico maior.

## Custo do argon2 e Saturação do Login

As senhas usam argon2id com o mínimo da OWASP por padrão: `ARGON2_MEMORY_KIB=19456` (19 MiB), `ARGON2_TIME_COST=2`, `ARGON2_PARALLELISM=1` (`Argon2PasswordHasher`, `src/users/infrastructure/crypto`); abaixo de m=19456 ou t=2 a aplicação não sobe. O seed (`prisma/seed.ts`) e os testes (`test/utils/hash-password.ts`) usam os mesmos valores. Um hash guardado com outros parâmetros (o padrão anterior era m=64 MiB, t=3, p=4) continua valendo: depois de um login com sucesso, o `LoginUseCase` chama o `USER_PASSWORD_REHASHER` do Users, que regrava o hash com os parâmetros atuais só se o hash guardado ainda for o verificado (`updateMany` com o hash antigo no `where`), para não desfazer uma troca de senha concorrente. O rehash roda em background depois da criação da sessão, sem atrasar a resposta; uma falha (fila cheia, por exemplo) só gera um log de erro e fica para o próximo login. Se outro login simultâneo do mesmo usuário já regravou o hash verificado, a checagem da sessão recusa o hash antigo; então o login relê o hash guardado e, se ele já tem os parâmetros atuais e aceita a senha, tenta a sessão mais uma vez com ele. E-mail desconhecido e conta bloqueada esperam a EMA dentro da mesma fila (seção anterior); até o primeiro login com sucesso, uma conta com hash antigo custa o preço antigo (~4×) e se distingue pelo tempo.

Cada instância calcula no máximo `ARGON2_MAX_CONCURRENCY` hashes ao mesmo tempo (padrão: as CPUs disponíveis, `os.availableParallelism()`, que respeita o `--cpus` do container, limitado a `UV_THREADPOOL_SIZE - 1`) e enfileira até `ARGON2_MAX_QUEUE` (padrão: 16 × a concorrência, uma espera de cerca de 16 hashes). Com a fila cheia, login, criação e troca de senha recebem na hora `503` `APP-004` com `Retry-After: 1`, sem calcular hash; e-mail existente, desconhecido e conta bloqueada passam pela mesma fila, então o `503` não revela contas. O limite é por processo: com várias réplicas, a capacidade soma.

`UV_THREADPOOL_SIZE`: o argon2 roda no pool de threads do libuv (padrão 4), o mesmo do `dns.lookup` (que o pg usa para conectar pelo nome do host), do `fs` e do crypto assíncrono. Com o limite abaixo do pool sobra pelo menos uma thread para eles, então em 2 vCPU (concorrência 2) não é preciso mudar nada. Em máquinas com mais CPUs, para usar todas, suba o pool antes de o Node iniciar, por exemplo `UV_THREADPOOL_SIZE=<CPUs + 2>` no ambiente do container. Sem limite, no teste de carga original (p=4), 10 logins simultâneos ocupavam o pool e as CPUs e o pg-pool dava timeout ao abrir conexões.

Teste de carga (imagem de produção, `--cpus 2 --memory 2g`, Postgres e Redis descartáveis, k6 com VUs em laço fechado, timeout de 5 s, 2000 usuários):

| Cenário | Antes (develop, m=64 MiB, t=3, p=4) | Depois (m=19 MiB, t=2, p=1, fila) |
|---|---|---|
| 10 VUs, 100% senha certa | 11,5 RPS, p50 819 ms, p95 1090 ms | 101 RPS, p50 96 ms, p95 123 ms |
| 25 VUs, 100% senha certa | 11,2 RPS, p95 2694 ms, 4,1% timeout | 107 RPS, p50 228 ms, p95 273 ms, 0 erro |
| 25 VUs, 20% senha errada | (10 VUs: 11,5 RPS, p95 1009 ms) | 91,5 RPS, p95 384 ms, 0 erro |
| 10 VUs, primeiro login de hashes antigos (rehash) | — | 13 RPS, p95 922 ms, 0 erro; os 525 usuários que entraram ficaram com m=19456,t=2,p=1 |
| 50 / 100 VUs | (não sustentado: timeouts de 5 s a partir de 15 VUs) | cerca de 65 logins/s com sucesso; o resto recebe `503` em p50 9 ms / 75 ms, sem timeout nem 500; `GET /health` durante 50 VUs: p95 41 ms (antes, com 25 VUs: 76 ms) |

Sob fila cheia, um cliente que repete na hora sem respeitar o `Retry-After` ainda custa cerca de 1 ms de CPU por `503` (a busca do usuário e a resposta), e com 50 VUs em laço fechado isso tira cerca de 40% da vazão de logins; o throttler por IP (`THROTTLE_LIMIT`, desligado no teste) é a defesa contra esse volume.

## Gerando um JWT para Desenvolvimento

Um pequeno script utilitário foi disponibilizado em `scripts/generate-token.ts`. Ele também pode ser executado via Makefile:
```bash
make auth-token
```
O script imprime um token pronto para uso e o payload utilizado. Edite a constante `payload` no script para simular diferentes usuários, roles e permissões:
```typescript
const payload = {
  sub: 'user-123',
  email: 'test@example.com',
  roles: ['ADMIN'],
  permissions: ['health:read', 'integrations:write'],
  // Obrigatórios: a API rejeita um token sem eles
  jti: randomUUID(),
  sid: randomUUID(),
};
```

## Utilizando o Token em Requisições

### cURL
```bash
TOKEN=$(npx ts-node scripts/generate-token.ts | grep -E '^ey' | head -n1)
curl -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/v1/auth/sessions
```

### Postman / Insomnia
1. Crie uma requisição.
2. Na aba **Authorization**, selecione **Bearer Token**.
3. Cole o token gerado pelo script (não inclua a palavra *Bearer* – o cliente a adicionará automaticamente).

### Swagger UI
O módulo Swagger já está configurado com `@ApiBearerAuth()` para endpoints protegidos. Clique no ícone de cadeado (**Authorize**), cole o token (apenas o valor) e clique em **Authorize**.

## Testando a Camada de Autenticação

### Testes Unitários
- `src/auth/infrastructure/strategies/jwt.strategy.spec.ts` – valida o tratamento do payload e o uso da secret.
- `src/auth/interface/guards/jwt-auth.guard.spec.ts` – garante que a guarda retorna 401 quando o token está ausente ou inválido.
- `src/auth/interface/guards/roles.guard.spec.ts` – cobre as verificações de role, incluindo cenários com arrays de roles vazios.

### Teste End-to-End (E2E)
Localizado em `test/users.e2e-spec.ts`:
```typescript
const loginRes = await request(app.getHttpServer() as never)
  .post('/api/v1/auth/login')
  .send({ email: 'admin@example.com', password });

await request(app.getHttpServer() as never)
  .get('/api/v1/users?page=1&limit=10')
  .set('Authorization', `Bearer ${loginRes.body.data.accessToken}`)
  .expect(200);
```
O teste faz login de verdade, garantindo a mesma secret e configuração utilizadas pela aplicação.

## Próximos Passos

- **Auth Micro-service** – extrair a emissão de tokens para um micro-serviço de autenticação dedicado e utilizar a mesma estratégia de guarda em todos os serviços.
- **Refresh Tokens** – implementar fluxo de refresh-token e uma blacklist de tokens para revogação.
- **Seed de Usuários** – adicionar um script de seed do Prisma para criar usuários padrão com diversas roles para testes manuais.

---

> **Dica**: mantenha o arquivo `scripts/generate-token.ts` fora do build de produção (ele já está excluído via `tsconfig.build.json`). Isso torna o script disponível para desenvolvedores sem afetar o pacote compilado.
