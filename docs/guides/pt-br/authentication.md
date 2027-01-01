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

## Retenção da Auditoria de Login

Cada tentativa de login grava uma linha em `auth.login_audits` com o IP e o User-Agent, que são dados pessoais. O `PrismaLoginAuditRepository` está entre os `CLEANABLE_TOKEN_REPOSITORIES`, então o job de limpeza do auth (o scheduler e o `POST /api/v1/auth/cleanup`) apaga as tentativas com mais de `LOGIN_AUDIT_RETENTION_DAYS` dias (padrão `90`, inteiro positivo). Aumente o valor se uma investigação ou uma regra legal exigir um histórico maior.

## Custo do argon2 e Saturação do Login

As senhas usam argon2id com o mínimo da OWASP por padrão: `ARGON2_MEMORY_KIB=19456` (19 MiB), `ARGON2_TIME_COST=2`, `ARGON2_PARALLELISM=1` (`Argon2PasswordHasher`, `src/users/infrastructure/crypto`); abaixo de m=19456 ou t=2 a aplicação não sobe. O seed (`prisma/seed.ts`) e os testes (`test/utils/hash-password.ts`) usam os mesmos valores. Um hash guardado com outros parâmetros (o padrão anterior era m=64 MiB, t=3, p=4) continua valendo: depois de um login com sucesso, o `LoginUseCase` chama o `USER_PASSWORD_REHASHER` do Users, que regrava o hash com os parâmetros atuais só se o hash guardado ainda for o verificado (`updateMany` com o hash antigo no `where`), para não desfazer uma troca de senha concorrente. O rehash roda em background depois da criação da sessão, sem atrasar a resposta; uma falha (fila cheia, por exemplo) só gera um log de erro e fica para o próximo login. Se outro login simultâneo do mesmo usuário já regravou o hash verificado, a checagem da sessão recusa o hash antigo; então o login relê o hash guardado e, se ele já tem os parâmetros atuais e aceita a senha, tenta a sessão mais uma vez com ele. E-mail desconhecido verifica contra um hash descartável gerado com os parâmetros atuais, então custa o mesmo que uma conta real; até o primeiro login com sucesso, uma conta com hash antigo custa o preço antigo (~4×) e se distingue pelo tempo.

Cada instância calcula no máximo `ARGON2_MAX_CONCURRENCY` hashes ao mesmo tempo (padrão: as CPUs disponíveis, `os.availableParallelism()`, que respeita o `--cpus` do container, limitado a `UV_THREADPOOL_SIZE - 1`) e enfileira até `ARGON2_MAX_QUEUE` (padrão: 16 × a concorrência, uma espera de cerca de 16 hashes). Com a fila cheia, login, criação e troca de senha recebem na hora `503` `APP-004` com `Retry-After: 1`, sem calcular hash; e-mail existente e desconhecido passam pela mesma fila, então o `503` não revela contas. O limite é por processo: com várias réplicas, a capacidade soma.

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
