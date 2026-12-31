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

## Revogação de Sessões ao Trocar Credenciais

Trocar a senha de um usuário ou tirá-lo de `ACTIVE` (`PATCH /api/v1/users/:id` com `password`, ou `status` `INACTIVE`/`PENDING`) encerra todas as sessões que ele tinha: o `UpdateUserUseCase` publica `users.user.credentials-changed` depois do update, e o `UserCredentialsChangedListener` do Auth roda o `LogoutAllUseCase` (blacklist do `jti` atual e do `sid` de cada sessão, revogação dos refresh tokens e das sessões). Os access e refresh tokens antigos recebem `401` na hora. Se a revogação falhar, a requisição também falha, e o mesmo `PATCH` pode ser repetido. Excluir o usuário faz o mesmo via `users.user.deleted`. Reapresentar um refresh token de uma sessão revogada (logout, troca de senha, desativação, evicção) recebe `401` sem a cascata da detecção de reuso, então quem guarda um token antigo não consegue deslogar o usuário das sessões abertas depois; um token rotacionado reusado com a sessão ainda ativa continua revogando todas as sessões do usuário.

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

## Login Social (OIDC)

Login com **Google** (contas pessoais), **Google Workspace** (restrito por domínio), **Apple** e **Microsoft Entra ID** (single e multi-tenant), via authorization code + PKCE (S256) + `state` + `nonce` com a biblioteca `openid-client`. O login social termina no mesmo `SessionOpenerService` do login por senha: abre a sessão dentro de `AUTH_MAX_ACTIVE_SESSIONS`, grava os mesmos cookies `accessToken`/`refreshToken`, registra a auditoria e funciona igual com refresh, logout e `GET /api/v1/auth/sessions`. Especificação completa em `.specs/features/auth-oidc-social-login/`.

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
3. O provedor volta para `GET /api/v1/auth/oidc/<provider>/callback` (a Apple usa `POST`, `form_post`). A API apaga o `oidc_tx`, confere `state`, marca o `jti` como usado no Redis (`SET NX PX` até o fim do `OIDC_TRANSACTION_TTL`; um segundo callback com o mesmo cookie recebe `invalid_state` antes de tocar o provedor), troca o `code` com o `code_verifier` e valida o ID token (assinatura pelo JWKS, `iss`, `aud`, `exp`, `nonce`).
4. Sucesso: cookies de sessão e `302` para `OIDC_SUCCESS_REDIRECT_URL` + `redirect`. Falha: `302` para `OIDC_ERROR_REDIRECT_URL?error=<código>`, com auditoria `FAILED` e log `warn` (sem tokens).

Códigos de erro: `access_denied` (usuário cancelou), `invalid_state` (cookie ausente, expirado, de outro fluxo ou repetido), `invalid_token` (troca ou ID token inválido, inclusive `code` já usado), `domain_not_allowed`, `tenant_not_allowed`, `email_not_verified`, `account_not_found`, `inactive_user`, `provider_unavailable` (discovery/JWKS/troca fora do ar ou acima de `OIDC_HTTP_TIMEOUT_MS`).

### Usuário e identidade

- Identidades externas ficam em `auth.external_identities`, únicas por (`provider`, `subject`) e uma por provedor por usuário. Com a identidade já vinculada, o login usa o usuário dela, mesmo que o e-mail tenha mudado no provedor.
- **Primeiro login**: com `OIDC_LINK_BY_EMAIL=true` (padrão), vincula ao usuário com o mesmo e-mail **só** quando o provedor afirma `email_verified` (Google, Workspace, Apple) e o e-mail prova a posse atual. No Google pessoal isso vale só para `@gmail.com`: uma conta Google pode ter qualquer endereço, verificado uma vez na criação, e quem saiu da empresa continua com ela; contas corporativas entram pelo Workspace, conferido pelo `hd`. Fora do Gmail o login Google exige `email_verified` e cria um usuário, mas nunca vincula por e-mail. Senão cria um usuário `ACTIVE`, **sem senha e sem nenhuma role ou permissão**: rotas com `@Roles`/`@Permissions` respondem `403` até um admin atribuir roles; rotas só autenticadas funcionam. Nome e avatar só são preenchidos na criação.
- **Conta criada só por identidade não confiável não recebe vínculo**: uma conta sem senha cujas identidades nunca comprovaram o e-mail (Entra, ou Google fora do Gmail) responde `account_not_found` a um login Google/Apple verificado com o mesmo e-mail. Sem isso, quem cria a conta pelo Entra com o e-mail da vítima (pre-account hijacking) receberia o login dela depois. Uma conta sem senha e sem identidade (criada por admin ou seed) continua vinculável.
- **Senha definida por admin** (`PATCH /api/v1/users/:id` com `password`): a conta passa a aceitar vínculo por e-mail, então as identidades que não comprovam o e-mail (Entra, Google fora do Gmail) são removidas e todas as sessões são encerradas (as sessões não guardam o método de login). A regra fica no `RemoveUntrustedIdentitiesUseCase`, para o reset de senha reutilizar.
- **Apple com e-mail de relay** (`@privaterelay.appleid.com`, "Ocultar meu e-mail"): o endereço é exclusivo do app e não prova posse de outra conta, então nunca vincula por e-mail; cria um usuário novo.
- **Entra ID nunca vincula por e-mail** (a claim `email` do Entra não é verificada, ataque nOAuth): o usuário é identificado por `<tid>:<oid>`, e um e-mail já cadastrado responde `account_not_found`.
- Usuário `INACTIVE`/`PENDING` ou excluído não entra (`inactive_user`), igual ao login por senha. Usuário criado via OIDC que tenta `POST /login` recebe `401`, como senha errada.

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

O `state` de uso único depende do Redis. Em produção, com qualquer login social ligado, `CACHE_ENABLED=false` falha no boot; em desenvolvimento só gera um aviso no log, e o `jti` não é registrado: o mesmo cookie pode ser reapresentado dentro do `OIDC_TRANSACTION_TTL`, barrado apenas pelo `code` de uso único do provedor e pelo `code_verifier` (PKCE). Com o cache ligado e o Redis fora do ar (ou ainda conectando logo após o boot), o callback falha fechado com `provider_unavailable`; o login por senha segue funcionando. O discovery de cada provedor só roda no primeiro login dele: a API sobe sem rede externa.

## Retenção da Auditoria de Login

Cada tentativa de login grava uma linha em `auth.login_audits` com o IP e o User-Agent, que são dados pessoais. O `PrismaLoginAuditRepository` está entre os `CLEANABLE_TOKEN_REPOSITORIES`, então o job de limpeza do auth (o scheduler e o `POST /api/v1/auth/cleanup`) apaga as tentativas com mais de `LOGIN_AUDIT_RETENTION_DAYS` dias (padrão `90`, inteiro positivo). Aumente o valor se uma investigação ou uma regra legal exigir um histórico maior.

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
