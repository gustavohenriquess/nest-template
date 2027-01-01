# Login social via OIDC — Design

**Spec**: `.specs/features/auth-oidc-social-login/spec.md`
**Status**: Approved — decisões D-01…D-14 tomadas (D-02: sem role). Implementado no PR #238.

## Ajustes feitos na implementação

Mudanças em relação ao rascunho, todas para reduzir código ou dependências; o comportamento da spec não muda.

| Rascunho | Implementado | Por quê |
| --- | --- | --- |
| Transação no Redis (`oidc:tx:<txId>`, `GETDEL`) | Transação inteira no cookie `oidc_tx`, um JWT HS256 assinado com chave derivada do `JWT_SECRET` (`HMAC(JWT_SECRET, 'oidc-transaction')`), `aud=oidc-transaction`, `exp = OIDC_TRANSACTION_TTL` | O Redis é opcional no template (`CACHE_ENABLED=false` por padrão, `CacheService` sem cliente); depender dele quebraria o login social na configuração padrão. A chave derivada impede usar o cookie como access token. Reuso do callback é barrado pelo `jti` da transação, inserido em `auth.oidc_consumed_transactions` (PK `jti`, `expiresAt`) antes da troca do `code`: `P2002` vira `invalid_state`, outra falha do banco falha fechado. Fica no Postgres, não no Redis, por custo (decisão do dono, revisão do #238); o `AuthCleanupService` apaga as linhas vencidas. |
| `OIDC_DEFAULT_ROLE` | Removido | D-02: usuário criado sem role. |
| `UserProvisioner.createFromExternalIdentity({..., roleName})` | `UserProvisioner.createWithExternalIdentity({ name, email, identity })`: um `prisma.user.create` com a identidade aninhada (atômico) | Sem role, não há o que conectar; o create aninhado dispensa transação explícita. |
| `lastLoginAt` na identidade | Removido | Nada lê o campo; a auditoria de login já registra cada entrada. |
| `LoginMethodFlags` (serviço) | Função `enabledLoginMethods(config)` | Só lê `ConfigService`; um serviço injetável não acrescentava nada. |
| `SessionOpener` | `SessionOpenerService` usado por `LoginUseCase` e `OidcLoginUseCase` | Como no rascunho. `SessionLimit.verifiedPasswordHash` virou opcional: o login social não confere senha, só status. |
| `POST` de callback fora da Apple → `405` | `404` | Mesmo padrão de rota desligada. |
| P3 (vincular/desvincular) | Adiado | Fora do MVP; registrado no débito técnico. |
| `/me` | Não existe no projeto; as rotas só autenticadas são testadas com `GET /api/v1/auth/sessions` | D-02 pede que rotas só autenticadas funcionem sem role. |


Decisões ativas respeitadas: AD-001/AD-002 (repositórios atrás de portas; limpeza via `CleanableRepository` quando houver), AD-003 (repositórios Prisma em `src/auth/infrastructure/persistence/prisma/prisma-*.repository.ts`), AD-005 (sessões multi-dispositivo com `createWithinLimit`, LRU, blacklist), AD-006 (tudo de auth em `src/auth/`, guards globais; `core/auth` só com decorators, `UserSession` e cookies). Nenhuma é substituída.

---

## Visão geral

```mermaid
sequenceDiagram
    participant B as Navegador
    participant API as OidcController
    participant P as Provedor (Google/Apple/Entra)
    participant UC as OidcLoginUseCase
    participant DB as Postgres

    B->>API: GET /api/v1/auth/oidc/:provider/authorize?redirect=/painel
    API-->>B: 302 provedor + Set-Cookie oidc_tx=<JWT {jti,provider,state,nonce,verifier,redirect}>
    B->>P: login + consentimento
    P-->>B: 302 (GET) ou form_post (POST, Apple)
    B->>API: /api/v1/auth/oidc/:provider/callback?code&state (+ cookie oidc_tx)
    API->>API: abre o oidc_tx (assinatura, exp, provedor, state)
    API->>DB: INSERT oidc_consumed_transactions (jti) — repetido: invalid_state
    API->>P: POST token (code + code_verifier [+ client_secret JWT Apple])
    API->>API: valida id_token (JWKS, iss, aud, exp, nonce) + regra do provedor (hd / tid)
    API->>UC: execute(claims, metadata)
    UC->>DB: identidade? vínculo por e-mail? cria usuário? (transação)
    UC->>DB: SessionRepository.createWithinLimit (AD-005)
    UC-->>API: tokens (TokenIssuerService)
    API-->>B: Set-Cookie accessToken/refreshToken + 302 OIDC_SUCCESS_REDIRECT_URL/painel
```

Ideia central: a parte OIDC termina em um objeto de claims já validado (`VerifiedExternalIdentity`). Daí para frente é o mesmo caminho do login por senha: abrir sessão, emitir tokens, auditar, gravar cookies.

---

## Biblioteca: `openid-client` (v6) em vez de Passport

| Critério | `openid-client` 6.x | Passport |
| --- | --- | --- |
| Dependências novas | 1 (`openid-client`, que traz `oauth4webapi` + `jose`) | 3+ estratégias (`passport-google-oauth20`, `passport-apple` de terceiros, `passport-azure-ad` **deprecated**) ou `passport-openidconnect` + código próprio para Apple/Entra |
| PKCE, `state`, `nonce` | Nativos (`randomPKCECodeVerifier`, `randomState`, `randomNonce`, `authorizationCodeGrant({ pkceCodeVerifier, expectedState, expectedNonce })`) | Variam por estratégia; várias guardam estado em `express-session`, que o projeto não usa |
| Validação do ID token | Assinatura via JWKS com cache, `iss`, `aud`, `exp`, `nonce` | Depende da estratégia |
| Entra multi-tenant | Suportado: ao descobrir em `login.microsoftonline.com` o cliente troca `{tenantid}` do issuer pelo `tid` do token (conferido em `openid-client@6.9.1/build/index.js`, `kEntraId`/`_expectedIssuer`) | `passport-azure-ad` deprecated |
| Apple `client_secret` JWT | `ClientAuth` é uma função `(as, client, body, headers)`; uma função própria assina o JWT a cada troca | Estratégia de terceiro |
| Encaixe no Nest | Serviço simples, sem guard Passport; o `PassportModule` atual segue só para JWT | Mais um guard/estratégia por provedor |

**Escolha: `openid-client`.** É a menor mudança (uma dependência, mantida pelo autor do `jose`) e cobre os quatro provedores. O pacote é ESM; o projeto roda Node ≥ 26 com `module: nodenext`, onde `require(esm)` é estável — **verificar no T1 com `npm run build` e Vitest** (risco listado abaixo). O JWT ES256 da Apple usa o `JwtService` de `@nestjs/jwt` já instalado (`algorithm: 'ES256'`, `privateKey`, `keyid`), sem nova dependência.

---

## Reuso do código atual

| Componente | Onde | Uso |
| --- | --- | --- |
| `SessionRepository.createWithinLimit` | `src/auth/domain/repositories/session.repository.ts` | Abre a sessão com limite e LRU. Hoje exige `verifiedPasswordHash`; vira opcional (ver abaixo). |
| `TokenIssuerService.issue` | `src/auth/application/services/token-issuer.service.ts` | Emite access + refresh token iguais aos do login. |
| `LoginAttemptedEvent` / `LoginAuditListener` | `src/auth/domain/events`, `src/auth/infrastructure/listeners` | Auditoria `SUCCESS`/`FAILED` do login social. |
| Cookies do login | `AuthController.setAuthCookies` + `src/core/auth/auth-cookies.ts` | Extrair `setAuthCookies` para `auth-cookies.ts` e chamar dos dois controllers. |
| `normalizeEmail` | `src/users/domain/value-objects/email.ts` | Comparação de e-mail no vínculo. |
| `UserAuthReader` | `src/users/application/ports/user-auth-reader.port.ts` | Ganha `findForOidc(email)` (sem hash) para o vínculo. |
| `CleanableRepository` + `AuthCleanupService` | `src/auth/application/services/auth-cleanup.service.ts` | O `PrismaOidcTransactionRepository` (Postgres, `auth.oidc_consumed_transactions`) marca cada `jti` usado e entra na limpeza das linhas vencidas, junto com a blacklist. A transação OIDC não usa o Redis. |
| `env.schema.ts` (zod + `superRefine`) | `src/core/config/` | Variáveis por provedor, obrigatórias só quando o provedor está ligado. |
| `@Public()` | `src/core/auth/decorators/public.decorator.ts` | Rotas `providers`, `authorize`, `callback`. |
| Padrão `*_ENABLED` + `booleanFromEnv` + `superRefine` | `src/core/config/env.schema.ts` (`PUBSUB_ENABLED`, `CACHE_ENABLED`, regra do `GCP_PRIMARY_PROJECT_ID`) | É o mecanismo de feature flag que o projeto já tem; as cinco flags de login seguem o mesmo formato. Não há biblioteca de feature flag. |

### Pontos de integração

| Sistema | Como |
| --- | --- |
| Postgres | Nova tabela `auth.external_identities` + `users.password` anulável, em **migration própria**. |
| Postgres (uso único) | Tabela `auth.oidc_consumed_transactions` (`jti` PK, `expiresAt`), em migration própria; limpa pelo `AuthCleanupService`. Sem Redis (ver decisão na tabela do topo). |
| Módulo `users` | Criação de usuário JIT por nova porta `UserProvisioner` exportada por `UsersModule` (Auth não escreve direto em `users`, como já é hoje). |

---

## Componentes

### `OidcProviderRegistry`
- **Propósito**: montar, a partir do env, a lista de provedores ligados e suas configurações `openid-client` (discovery preguiçoso e com cache em memória, para não depender de rede no boot — OIDC-13).
- **Local**: `src/auth/infrastructure/oidc/oidc-provider.registry.ts`
- **Interface**:
  - `enabledKeys(): OidcProviderKey[]`
  - `get(key): Promise<OidcProviderRuntime>` — `404` se desligado; `provider_unavailable` se o discovery falhar.
- **Tipos**: `OidcProviderKey = 'google' | 'google-workspace' | 'apple' | 'microsoft'`.

### `LoginMethodFlags`
- **Propósito**: única fonte de verdade sobre quais tipos de login estão ligados (OIDC-10…18).
- **Local**: `src/auth/application/services/login-method-flags.service.ts`
- **Interface**:
  - `enabled(): LoginMethod[]` — na ordem `password`, `google`, `google-workspace`, `apple`, `microsoft`.
  - `isEnabled(method): boolean`
  - `assertEnabled(method): void` — lança `NotFoundException` quando desligado.
- **Tipos**: `LoginMethod = 'password' | OidcProviderKey`.
- **Dependências**: `ConfigService` (lê as flags já validadas pelo zod).
- **Uso**: `AuthController.login` chama `assertEnabled('password')` na primeira linha (OIDC-14); `OidcController` chama `assertEnabled(provider)`; `OidcProviderRegistry` só monta os provedores ligados.

### Rota `GET /api/v1/auth/providers`
- **Local**: `GET /api/v1/auth/providers` no próprio `AuthController` (sem controller novo).
- **Resposta**: `{ providers: LoginMethod[] }` via `ApiEnvelopedResponse`, `@Public()` (OIDC-12).

### `OidcProviderPolicy` (uma por provedor)
- **Propósito**: o que muda entre provedores, isolado e testável sem rede.
- **Local**: `src/auth/infrastructure/oidc/policies/*.policy.ts`
- **Interface**:
  - `authorizationParams(): Record<string,string>` — escopos, `response_mode=form_post` (Apple), `hd` (Workspace), `prompt=select_account` (Google).
  - `clientAuth(): ClientAuth` — `ClientSecretPost` (Google/Entra) ou assinador ES256 (Apple).
  - `verify(claims, rawCallback): VerifiedExternalIdentity` — regras próprias: `hd` (OIDC-32), `tid` (OIDC-50…52), subject `tid:oid` (OIDC-53), nome do form `user` (OIDC-43).
  - `canLinkByEmail: boolean` — `true` em Google/Workspace/Apple, `false` em Entra (D-04).

### `AppleClientSecretSigner`
- **Local**: `src/auth/infrastructure/oidc/apple-client-secret.signer.ts`
- **Interface**: `sign(): string` — JWT ES256, `iss=TEAM_ID`, `sub=CLIENT_ID`, `aud=https://appleid.apple.com`, `kid=KEY_ID`, `exp = agora + 5 min`.

### `OidcTransactionStore`

A transação inteira vai no cookie `oidc_tx` (`OidcTransactionCodec`); no banco fica só o `jti` já usado.

- **Local**: `src/auth/infrastructure/persistence/prisma/prisma-oidc-transaction.repository.ts` (Postgres, tabela `auth.oidc_consumed_transactions`).
- **Interface**: `consume(jti, expiresAt): Promise<boolean>` (`INSERT`; `false` quando o `jti` já existe, qualquer outra falha é relançada e o callback falha fechado).
- `CleanableRepository`: `cleanupExpired()` apaga as linhas com `expiresAt` vencido, no `AuthCleanupService`.

### `ExternalIdentityRepository`
- **Local**: porta `src/auth/domain/repositories/external-identity.repository.ts`; `PrismaExternalIdentityRepository` em `src/auth/infrastructure/persistence/prisma/` (AD-003).
- **Interface**:
  - `findUserId(provider, subject): Promise<string | null>` — ignora usuário com `deletedAt` (OIDC-26).
  - `link(input): Promise<void>` — `P2002` em (`provider`,`subject`) vira releitura (caso de borda de concorrência).

### `UserProvisioner` (no módulo `users`)
- **Local**: porta `src/users/application/ports/user-provisioner.port.ts`, serviço ao lado do `UserAuthReader`.
- **Interface**: `createFromExternalIdentity({ name, email, roleName, identity }): Promise<User>` — cria usuário `ACTIVE`, `password = null`, role `OIDC_DEFAULT_ROLE` e a identidade **na mesma transação Prisma** (OIDC-22).

### `OidcLoginUseCase`
- **Local**: `src/auth/application/use-cases/oidc-login.use-case.ts`
- **Interface**: `execute(identity: VerifiedExternalIdentity, metadata: LoginMetadata): Promise<IssuedTokens>`
- **Passos**: resolve usuário (OIDC-20 → 21 → 22, ou recusa OIDC-23/26) → checa `isActive` (OIDC-25) → `createWithinLimit` sem hash → `tokenIssuer.issue` → audita.
- **Reusa**: o mesmo trecho de `LoginUseCase` de sessão/tokens/auditoria, extraído para um `SessionOpener` (`src/auth/application/services/session-opener.service.ts`) usado pelos dois casos de uso. Única refatoração no login atual.

### `OidcController`
- **Local**: `src/auth/interface/controllers/oidc.controller.ts`
- **Rotas** (todas `@Public()`, prefixo `api/v1/auth/oidc`):
  - `GET :provider/authorize` e `callback` de provedor desligado → `NotFoundException` (`404`), checado pelo `LoginMethodFlags` antes de qualquer outra coisa (OIDC-10).
  - `GET :provider/authorize?redirect=` → `302`
  - `GET :provider/callback` e `POST :provider/callback` (o `POST` só aceito para `apple`; outros → `405`)
- Cookie `oidc_tx`: HttpOnly, `Secure` em produção, `Path=/api/v1/auth/oidc`, `Max-Age = OIDC_TRANSACTION_TTL`. **`SameSite=None` para a Apple** (form_post é POST entre sites e não leva cookie `Lax`); `Lax` para os demais. Em dev sem HTTPS a Apple não funciona — limitação da própria Apple.

---

## Modelo de dados

Migration própria `prisma/schema/migrations/<timestamp>_auth_external_identities/`:

```prisma
model ExternalIdentity {
  id        String   @id @default(uuid())
  userId    String
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  provider  String   // 'google' | 'google-workspace' | 'apple' | 'microsoft'
  subject   String   // sub; no Entra: "<tid>:<oid>"
  email     String?  // e-mail visto no último vínculo, só para suporte/auditoria
  tenantId  String?  // tid (Entra) ou hd (Workspace)
  createdAt DateTime @default(now())
  lastLoginAt DateTime @default(now())

  @@unique([provider, subject])
  @@unique([userId, provider])
  @@map("external_identities")
  @@schema("auth")
}

model User {
  // ...
  password           String?            // era String (D-06)
  externalIdentities ExternalIdentity[]
}
```

- `provider` como `String` (e não enum) para adicionar provedor sem migration de enum; o valor é validado pelo `OidcProviderKey` na aplicação.
- `users.password` anulável: `LoginUseCase` já passa `user?.password` ao `PasswordHasher.verify`, que trata hash ausente em tempo constante; o `verifiedPasswordHash` do `createWithinLimit` vira `string | null` e, quando `null`, a checagem de corrida passa a comparar só `status`/`deletedAt`.

```ts
interface VerifiedExternalIdentity {
  provider: OidcProviderKey;
  subject: string;
  email: string | null;       // normalizado
  emailVerified: boolean;     // email_verified === true || === 'true'
  name: string | null;
  tenantId: string | null;
  canLinkByEmail: boolean;
}

interface OidcTransaction {
  provider: OidcProviderKey;
  state: string;
  nonce: string;
  codeVerifier: string;
  redirectPath: string | null; // já validado como caminho relativo
  createdAt: number;
}
```

---

## Variáveis de ambiente

Tudo opcional quando o provedor está desligado; `superRefine` exige o resto quando `*_ENABLED=true` (OIDC-11).

**Feature flags de login** (OIDC-14…17):

| Flag | Default |
| --- | --- |
| `AUTH_PASSWORD_LOGIN_ENABLED` | `true` |
| `OIDC_GOOGLE_ENABLED` | `false` |
| `OIDC_GOOGLE_WORKSPACE_ENABLED` | `false` |
| `OIDC_APPLE_ENABLED` | `false` |
| `OIDC_MICROSOFT_ENABLED` | `false` |

- Hoje `booleanFromEnv()` tem default fixo `false` e trata qualquer texto diferente de `true` como `false`. As flags de login usam uma variante estrita `strictBooleanFromEnv(default)`: aceita só `true`/`false` (sem diferenciar maiúsculas) e recebe o default, para a senha nascer ligada e um erro de digitação (`ture`) falhar no boot em vez de desligar o login em silêncio (OIDC-17). As flags antigas (`PUBSUB_ENABLED` etc.) não mudam.
- `superRefine`: se as cinco flags forem `false`, erro em `AUTH_PASSWORD_LOGIN_ENABLED` com a mensagem "At least one login method must be enabled" (OIDC-16).

| Variável | Default | Notas |
| --- | --- | --- |
| `OIDC_CALLBACK_BASE_URL` | — | Obrigatória se algum provedor ligado. Ex.: `https://api.exemplo.com`; callback = `<base>/api/v1/auth/oidc/<provider>/callback`. |
| `OIDC_SUCCESS_REDIRECT_URL` / `OIDC_ERROR_REDIRECT_URL` | — | Obrigatórias se algum provedor ligado; em produção precisam ter origem em `ALLOWED_ORIGINS`. |
| `OIDC_TRANSACTION_TTL` | `10m` | `durationMsFromEnv`. |
| `OIDC_HTTP_TIMEOUT_MS` | `5000` | Discovery, JWKS e troca. |
| `OIDC_LINK_BY_EMAIL` | `true` | D-04. |
| `OIDC_GOOGLE_ENABLED`, `OIDC_GOOGLE_CLIENT_ID`, `OIDC_GOOGLE_CLIENT_SECRET` | `false` | |
| `OIDC_GOOGLE_WORKSPACE_ENABLED`, `..._CLIENT_ID`, `..._CLIENT_SECRET`, `OIDC_GOOGLE_WORKSPACE_ALLOWED_DOMAINS` | `false` | Domínios CSV, minúsculos (OIDC-30). |
| `OIDC_APPLE_ENABLED`, `OIDC_APPLE_CLIENT_ID` (Services ID), `OIDC_APPLE_TEAM_ID`, `OIDC_APPLE_KEY_ID`, `OIDC_APPLE_PRIVATE_KEY` | `false` | Chave PEM `.p8` com `\n` escapado; nunca logada. |
| `OIDC_MICROSOFT_ENABLED`, `OIDC_MICROSOFT_CLIENT_ID`, `OIDC_MICROSOFT_CLIENT_SECRET`, `OIDC_MICROSOFT_TENANT` | `false` | `TENANT` = GUID (single) ou `organizations`/`common` (multi). `consumers` recusado no boot. |
| `OIDC_MICROSOFT_ALLOWED_TENANT_IDS` | — | Obrigatória no multi-tenant (D-07); `*` libera todos. |

`.env.example` e `test/.env.e2e` ganham as chaves com provedores desligados.

---

## Tratamento de erros

Todo erro do callback vira `302 OIDC_ERROR_REDIRECT_URL?error=<código>` (o navegador está no meio de um redirect; JSON não serviria). `authorize` com provedor desligado responde `404` JSON normal.

| Código | Quando | Auditoria |
| --- | --- | --- |
| `access_denied` | Provedor devolveu `error` (usuário cancelou) | `FAILED` |
| `invalid_state` | Cookie/transação ausente, expirada, já usada ou `state` diferente | `FAILED` |
| `invalid_token` | Troca falhou ou ID token inválido (assinatura, `iss`, `aud`, `exp`, `nonce`) | `FAILED` |
| `domain_not_allowed` | `hd` ausente ou fora da lista (Workspace) | `FAILED` |
| `tenant_not_allowed` | `tid` fora da lista ou tenant MSA (Entra) | `FAILED` |
| `email_not_verified` | Sem identidade e e-mail não verificado | `FAILED` |
| `account_not_found` | O e-mail (ou o provedor, para o usuário) já pertence a uma conta que este login não pode assumir: usuário excluído (OIDC-26), e-mail de conta existente no Entra (OIDC-54) ou com `OIDC_LINK_BY_EMAIL=false` | `FAILED` |
| `inactive_user` | Usuário `INACTIVE`/`PENDING` | `FAILED` (com `userId`) |
| `provider_unavailable` | Timeout/erro de rede no discovery, JWKS ou troca | `FAILED` + log `warn` |

O motivo detalhado vai só para o log (`provider`, `reason`, `userId`), nunca `code`, tokens, `client_secret` ou chave Apple.

---

## Riscos e pontos de atenção

| Ponto | Local | Impacto | Mitigação |
| --- | --- | --- | --- |
| `openid-client` é ESM-only | `package.json` / build CJS do Nest | Build ou Vitest podem falhar ao importar | T1 é um spike: instalar, importar no serviço, rodar `build`, `test`, `test:e2e`. Se falhar, `import()` dinâmico no registry. |
| `createWithinLimit` acoplado à senha | `src/auth/infrastructure/persistence/prisma/prisma-session.repository.ts:52-66` | Login sem senha não abre sessão | `verifiedPasswordHash: string \| null`; teste de corrida mantém o caso com senha. |
| `users.password NOT NULL` hoje | `prisma/schema/auth.prisma` (`User.password`) | JIT impossível sem senha falsa | Migration torna anulável (D-06); revisar `UserMapper` e DTOs que assumem `string`. |
| Tomada de conta por e-mail não verificado (nOAuth no Entra) | Vínculo OIDC-21 | Invasor cria conta Entra com e-mail da vítima | Vínculo só com `email_verified` e `canLinkByEmail`; Entra fora (D-04). |
| Login CSRF / troca de sessão | Callback | Invasor faz a vítima entrar na conta dele | `state` + cookie `oidc_tx` amarrado ao navegador + uso único. |
| Open redirect | `redirect` do `authorize` | Phishing | Só caminho relativo (D-09). |
| Cookie `SameSite=None` da Apple | `oidc_tx` | Cookie vai em POST entre sites | Só contém `txId` aleatório de uso único, TTL curto, path restrito; não autentica nada sozinho. |
| Provedores reais no CI | e2e | CI dependeria de rede/credenciais | e2e com servidor OIDC fake local (`oidc-provider` como devDependency ou JWKS + endpoints mínimos com `jose`) — decidir no Tasks; sem credenciais reais no repo. |

---

## Decisões técnicas

| Decisão | Escolha | Por quê |
| --- | --- | --- |
| Biblioteca | `openid-client` 6 | Menor número de dependências, PKCE/nonce/Entra nativos. |
| Onde guardar a transação | Cookie `oidc_tx` assinado (JWT com chave derivada do `JWT_SECRET`) + `jti` usado no Postgres | O Redis é opcional no template e ficou fora por custo (decisão do dono, revisão do #238); o Postgres já é obrigatório e dá o uso único com uma chave primária. |
| Entrega dos tokens | Cookies do login + `302` | D-08; nenhum token em URL. |
| Feature flag | `*_ENABLED` no `env.schema.ts`, lidas por `LoginMethodFlags` | Mecanismo que o projeto já usa; sem dependência nova. |
| Tipo desligado | `404` | Igual a rota inexistente; `403` revelaria que o método existe e só está fechado. |
| Subject do Entra | `tid:oid` | `oid` é estável por tenant e recomendado pela Microsoft para identificar usuário; `tid` evita colisão entre tenants. |
| Assinatura do segredo Apple | `JwtService` (ES256) | Já instalado. |

Decisão de projeto candidata a `AD-007` (registrar no `STATE.md` só depois da aprovação): "Identidades de provedores externos ficam em `auth.external_identities` (`provider`,`subject` únicos) e todo login externo termina no mesmo `SessionOpener` do login por senha."

---

## Conflitos esperados com as ondas paralelas

| Arquivo | Onda | Conflito |
| --- | --- | --- |
| `prisma/schema/auth.prisma` (`model User`) | L1 (lockout: contadores no `User`?), L2 (`emailVerifiedAt`, tokens de reset/verificação) | Todas mexem no `User`; resolver juntando campos. Migrations ficam em pastas separadas (sem conflito de arquivo, só de ordem). |
| `src/auth/auth.module.ts` | L1, L2 | Novos providers/controllers na mesma lista. |
| `src/core/config/env.schema.ts`, `.env.example`, `test/.env.e2e` | L1, L2 | Novas variáveis no mesmo bloco de auth. |
| `src/auth/application/use-cases/login.use-case.ts` | L1 (lockout no login) | Extração do `SessionOpener` encosta no mesmo método. |
| `docs/guides/*/authentication.md`, `docs/technical-debt.md` | L1, L2 | Seções novas. |

Nesta onda (só spec) nenhum desses arquivos é alterado; os conflitos aparecem na implementação.
