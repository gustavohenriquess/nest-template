# Login social via OIDC — Especificação

**Status**: Approved — todas as decisões D-01…D-14 tomadas pelo dono em 2026-12-31; implementação no mesmo PR (#238).
**Escopo**: Complex (domínio novo, auth, chamadas externas, estado persistido) → Specify completo + Design.

## Problema

Hoje o único jeito de entrar é e-mail + senha (`POST /api/v1/auth/login`). Quem usa o template precisa oferecer login com Google, Apple e Microsoft, e restringir o acesso corporativo a domínios Google Workspace ou tenants Entra ID, sem perder o que o login atual já garante: sessões multi-dispositivo (AD-005), rotação de refresh token, blacklist e auditoria.

## Objetivos

- [ ] Login com Google (contas pessoais), Apple, Microsoft Entra ID (single e multi-tenant) e Google Workspace (restrito por `hd`) usando authorization code + PKCE + `state` + `nonce`.
- [ ] O login social termina emitindo **as mesmas** sessões e tokens do login por senha (cookies `accessToken`/`refreshToken`, `auth.sessions`, `auth.refresh_tokens`), sem novo formato de token.
- [ ] Cada tipo de login (senha, Google, Google Workspace, Apple, Entra ID) é ligado/desligado por uma feature flag de env; tipo desligado responde `404` e some da listagem; desligar todos falha no boot.
- [ ] Identidades externas ficam em tabela própria (`provider` + `subject`), e o vínculo com um usuário existente só acontece com e-mail verificado pelo provedor.

## Fora de escopo

| Item | Motivo |
| --- | --- |
| Logout federado (RP-initiated / back-channel logout) | Nosso logout já revoga sessão e tokens locais; logout no provedor é outra feature. |
| Guardar/renovar access/refresh tokens do provedor | Só usamos o ID token para autenticar; não chamamos APIs do provedor depois do login. |
| Vincular/desvincular provedores na conta logada (P3, OIDC-60/61) | Adiado: P3 não entra no MVP; registrado em `docs/technical-debt.md`. |
| Provisionamento SCIM / sincronização de grupos e roles do IdP | Fora do login; roles continuam geridas pelo módulo `roles`. |
| Login social em clientes sem cookie (mobile nativo, `AUTH_REFRESH_TOKEN_IN_BODY=true`) | Depende da decisão D-08; MVP entrega via cookie + redirect. |
| Outros provedores (GitHub, Facebook, Keycloak genérico) | O design permite adicionar depois, mas não entram nesta onda. |
| Contas Microsoft pessoais (MSA, tenant `consumers`) | Pedido fala em Entra ID single/multi-tenant; MSA tem `iss`/`tid` fixos e regras de e-mail diferentes. |

---

## Decisões de produto em aberto

Todas decididas pelo dono em 2026-12-31: D-02 mudou (sem role); D-03…D-14 valem como propostas.

| ID | Pergunta | Default proposto | Por quê | Confirmado? |
| --- | --- | --- | --- | --- |
| D-01 | Criar usuário automaticamente no primeiro login social (JIT)? | **Sim, sempre** (sem flag `OIDC_AUTO_CREATE_USERS`). Quem quiser fechar o cadastro desliga o provedor (OIDC-10) ou restringe domínio/tenant (OIDC-32, OIDC-51). | Decisão do dono em 2026-12-31. | **y** |
| D-02 | Qual role o usuário criado via OIDC recebe? | **Nenhuma** (nem `BASIC`): roles e permissões vazias até um admin atribuir. Rotas com `@Roles`/`@Permissions` respondem `403`; rotas só autenticadas funcionam. | Decisão do dono em 2026-12-31: nenhum privilégio por cadastro aberto. | **y** |
| D-03 | Status do usuário criado via OIDC: `ACTIVE` ou `PENDING`? | **`ACTIVE`** quando o provedor afirma o e-mail como verificado; senão a criação é recusada. | `PENDING` bloqueia o login (`ForbiddenError`) e tornaria o JIT inútil sem fluxo de aprovação. | **y** |
| D-04 | Vincular automaticamente a conta existente pelo e-mail? | **Sim**, só quando o provedor marca o e-mail como verificado **e** o provedor é confiável para isso (Google, Google Workspace, Apple). Entra ID **não** vincula por e-mail por padrão (`email` no Entra não é verificado). Configurável por `OIDC_LINK_BY_EMAIL` (default `true`). | É o pedido da onda; o risco de tomada de conta só existe com e-mail não verificado, e o Entra é o caso conhecido (nOAuth). | **y** |
| D-05 | Vincular por e-mail a usuário `INACTIVE`/`PENDING`? | **Vincula, mas o login segue a regra atual**: `INACTIVE`/`PENDING` → `403 Inactive or pending user`. | Não deixa o login social contornar desativação feita pelo admin. | **y** |
| D-06 | Usuário criado via OIDC fica sem senha? | **Sim**: `users.password` passa a aceitar `NULL`; login por senha desse usuário responde `401` igual a senha errada. Definir senha depois fica para o fluxo de reset (onda L2). | Senha aleatória escondida é segredo sem dono; `NULL` é explícito e o hasher já trata hash ausente em tempo constante. | **y** |
| D-07 | Multi-tenant Entra: aceitar qualquer tenant ou só uma lista? | **Só lista**: `OIDC_MICROSOFT_ALLOWED_TENANT_IDS` obrigatória quando `OIDC_MICROSOFT_TENANT` é `organizations`/`common`; aceitar qualquer tenant exige `*` explícito. | Multi-tenant aberto permite que qualquer organização crie contas; deixar isso explícito evita surpresa. | **y** |
| D-08 | Como entregar a sessão ao front depois do callback? | **Cookies + redirect 302** para `OIDC_SUCCESS_REDIRECT_URL` (mesmos cookies do login). Clientes sem cookie ficam para depois (ver Fora de escopo). | É o único formato que não expõe token em URL; reaproveita `setAuthCookies`. | **y** |
| D-09 | Para onde o usuário volta depois do login? Aceitar `redirect` dinâmico? | **Sim, só caminhos relativos** (`/painel`) anexados a `OIDC_SUCCESS_REDIRECT_URL`; URL absoluta ou de outro host é ignorada. | Evita open redirect sem impedir deep link. | **y** |
| D-10 | Google pessoal e Google Workspace são o mesmo provedor no banco? | **Não**: chaves distintas `google` e `google-workspace`, cada uma com suas credenciais. Mesmo `sub` pode aparecer nas duas linhas e apontar para o mesmo usuário. | Mantém ligar/desligar e regras (`hd`) independentes; o vínculo por e-mail/`sub` junta as contas. | **y** |
| D-11 | Atualizar nome/avatar do usuário a cada login social? | **Não**: só preenche na criação. Apple só manda nome no primeiro login; sem nome, usa a parte local do e-mail. | Não sobrescreve dados que o usuário editou no nosso sistema. | **y** |
| D-12 | O lockout por senha (onda L1) bloqueia o login social? | **Não**: lockout conta só falhas de senha; login social de usuário bloqueado por senha funciona. | O provedor já autenticou; bloquear puniria o usuário pelo ataque de terceiros à senha. Confirmar com L1. | **y** |
| D-13 | E-mail do usuário criado via OIDC conta como verificado (onda L2)? | **Sim**: quando a L2 criar `emailVerifiedAt`, o JIT grava o instante do login. Como a L2 ainda não foi mergeada, esta onda não cria a coluna; o ajuste fica para o merge da L2 (ver `docs/technical-debt.md`). | O provedor acabou de afirmar `email_verified`. | **y** |
| D-14 | E-mail relay da Apple (`@privaterelay.appleid.com`) pode vincular conta existente? | **Não vincula** (checagem explícita do domínio: a identidade relay tem `trustsEmail=false`), só cria/usa identidade. | Comportamento natural; registrado para não virar bug reportado. | **y** |

**Perguntas abertas restantes**: nenhuma fora da tabela acima.

---

## User stories

### P1: Login com Google (contas pessoais) ⭐ MVP

**Como** usuário final, **quero** entrar com minha conta Google **para** não criar senha.

**Critérios (EARS)**:

1. **OIDC-01** WHEN o cliente chama `GET /api/v1/auth/oidc/google/authorize` com o provedor ligado THEN o sistema SHALL gerar `state`, `nonce` e `code_verifier` aleatórios (≥ 32 bytes), gravar a transação no cookie HttpOnly `oidc_tx`, assinado (HS256 com chave derivada do `JWT_SECRET`) e com validade `OIDC_TRANSACTION_TTL` (default 10 min), e responder `302` para o endpoint de autorização do provedor com `response_type=code`, `scope=openid email profile`, `code_challenge_method=S256`, `state` e `nonce`.
2. **OIDC-02** WHEN o provedor redireciona para `/api/v1/auth/oidc/google/callback` com `code` e `state` THEN o sistema SHALL ler e apagar o cookie `oidc_tx`, exigir assinatura válida, provedor igual e `state` igual ao da transação e trocar o `code` enviando o `code_verifier`.
3. **OIDC-03** WHEN o ID token é recebido THEN o sistema SHALL validar assinatura (JWKS do provedor), `iss`, `aud`, `exp`, `iat` e `nonce` igual ao da transação, e SHALL recusar algoritmo `none`/HS*.
4. **OIDC-04** WHEN a validação passa THEN o sistema SHALL resolver o usuário (OIDC-20…24), abrir sessão pelo mesmo caminho do login por senha (limite `AUTH_MAX_ACTIVE_SESSIONS`, LRU, auditoria `SUCCESS`), gravar os cookies `accessToken` e `refreshToken` iguais aos do `POST /auth/login` e responder `302` para `OIDC_SUCCESS_REDIRECT_URL`.
5. **OIDC-05** *(state de uso único, ajuste de revisão do #238)* THE transação SHALL ter um `jti`, marcado como consumido no Redis (`SET NX PX` até o `exp`) antes da troca do `code`; um segundo callback com a mesma transação recebe `invalid_state`. Em produção com login social ligado, `CACHE_ENABLED=false` SHALL falhar no boot; em desenvolvimento só avisa, e só o `code` e o PKCE de uso único barram o replay. Com o Redis ligado mas indisponível, o callback SHALL falhar fechado com `provider_unavailable`.
   WHEN `state` ausente/diferente, transação expirada ou já usada, cookie `oidc_tx` ausente, `error` vindo do provedor ou falha na troca/validação THEN o sistema SHALL não criar sessão, registrar auditoria `FAILED` com o motivo no log (sem tokens) e responder `302` para `OIDC_ERROR_REDIRECT_URL?error=<código>` (códigos na tabela de erros do design).

**Teste independente**: com um provedor fake (servidor OIDC de teste no e2e), `authorize` → `callback` termina com cookies válidos e `GET /api/v1/auth/sessions` lista a sessão.

### P1: Feature flag por tipo de login ⭐ MVP

**Como** quem opera o template, **quero** ligar e desligar cada tipo de login por uma variável de ambiente **para** expor só os métodos que o produto usa, sem mudar código.

Tipos e flags (uma por tipo, mesmo mecanismo `*_ENABLED` + `booleanFromEnv` já usado em `PUBSUB_ENABLED`, `CACHE_ENABLED` etc. em `src/core/config/env.schema.ts`; o projeto não tem outra biblioteca de feature flag):

| Tipo | Chave na listagem | Flag | Default |
| --- | --- | --- | --- |
| Senha | `password` | `AUTH_PASSWORD_LOGIN_ENABLED` | `true` |
| Google (pessoal) | `google` | `OIDC_GOOGLE_ENABLED` | `false` |
| Google Workspace | `google-workspace` | `OIDC_GOOGLE_WORKSPACE_ENABLED` | `false` |
| Apple | `apple` | `OIDC_APPLE_ENABLED` | `false` |
| Microsoft Entra ID | `microsoft` | `OIDC_MICROSOFT_ENABLED` | `false` |

**Critérios (EARS)**:

1. **OIDC-10** WHEN a flag de um provedor social não é `true` THEN `GET /api/v1/auth/oidc/<provider>/authorize` e `GET|POST /api/v1/auth/oidc/<provider>/callback` SHALL responder `404 Not Found` com o envelope de erro padrão, igual a uma rota inexistente (não revela que o provedor existe no código).
2. **OIDC-11** WHEN um provedor social está ligado e falta variável obrigatória dele THEN a aplicação SHALL falhar no boot com erro de validação do `env.schema.ts` apontando a variável.
3. **OIDC-12** WHEN `GET /api/v1/auth/providers` é chamado THEN o sistema SHALL responder (rota pública) `{ "providers": [...] }` só com as chaves dos tipos ligados, na ordem da tabela acima, sem nenhum segredo nem configuração.
4. **OIDC-13** WHILE nenhum provedor social está ligado THE sistema SHALL subir sem chamar discovery de nenhum provedor (o template continua funcionando sem rede externa).
5. **OIDC-14** WHEN `AUTH_PASSWORD_LOGIN_ENABLED=false` THEN `POST /api/v1/auth/login` SHALL responder `404 Not Found` (mesmo padrão de OIDC-10) sem consultar o banco nem o hasher, e `password` SHALL não aparecer em `GET /api/v1/auth/providers`.
6. **OIDC-15** WHILE `AUTH_PASSWORD_LOGIN_ENABLED=false` THE rotas de sessão (`refresh`, `logout`, `logout-all`, `sessions`) SHALL continuar funcionando, porque servem sessões abertas por qualquer tipo de login.
7. **OIDC-16** WHEN todas as cinco flags estão desligadas ao mesmo tempo THEN a aplicação SHALL falhar no boot com erro de validação do `env.schema.ts` ("At least one login method must be enabled").
8. **OIDC-17** WHEN uma flag não é informada THEN o sistema SHALL usar o default da tabela (senha ligada, sociais desligados); WHEN o valor não é `true`/`false` (sem diferenciar maiúsculas) THEN o boot SHALL falhar, em vez de tratar o valor como `false`.
9. **OIDC-18** WHEN um tipo é desligado com o sistema em uso THEN as sessões já abertas por ele SHALL continuar válidas até expirar ou ser revogadas (a flag controla só a entrada, não derruba sessões).

**Teste independente**: subir a app com combinações de flags e conferir `GET /api/v1/auth/providers`, o `404` das rotas desligadas e a falha de boot com todas desligadas.

### P1: Identidade externa e vínculo seguro ⭐ MVP

1. **OIDC-20** WHEN existe identidade com o mesmo (`provider`, `subject`) THEN o sistema SHALL usar o usuário dela, sem olhar o e-mail.
2. **OIDC-21** WHEN não existe identidade, `OIDC_LINK_BY_EMAIL=true`, o provedor permite vínculo por e-mail (D-04), a claim `email_verified` é verdadeira (booleano `true` ou string `"true"`) e existe usuário não excluído com o mesmo e-mail normalizado THEN o sistema SHALL criar a identidade apontando para esse usuário. Exceção (pre-account hijacking, ajuste de revisão do #238): WHEN esse usuário não tem senha e todas as identidades dele são de provedores que não comprovam o e-mail (Entra) THEN o sistema SHALL recusar com `account_not_found`, sem vincular. No Google pessoal só um e-mail `@gmail.com` permite o vínculo (ajuste da re-revisão do #238); outros domínios exigem `email_verified`, criam usuário e nunca vinculam. WHEN um admin define a senha (`PATCH /users/:id`) THEN o sistema SHALL remover as identidades que não comprovam o e-mail e encerrar as sessões do usuário (`RemoveUntrustedIdentitiesUseCase`, reutilizável pelo reset de senha).
3. **OIDC-22** WHEN não existe identidade nem vínculo possível e o e-mail é verificado THEN o sistema SHALL criar, em uma transação, usuário (`ACTIVE`, sem senha, sem roles nem permissões — D-02) e identidade.
4. **OIDC-23** WHEN não há identidade e o token não traz e-mail, ou o provedor que afirma e-mail (Google, Workspace, Apple) não o marca como verificado, THEN o sistema SHALL recusar com `email_not_verified`, sem criar nem vincular nada. (Entra ID não afirma e-mail: o usuário é garantido pelo tenant permitido, então a criação exige só o e-mail presente — ajuste da implementação, senão nenhum usuário Entra poderia ser criado.)
5. **OIDC-24** *(removido: D-01 decidiu sempre criar o usuário; não há modo sem JIT.)*
6. **OIDC-25** WHEN o usuário resolvido está `INACTIVE`/`PENDING` THEN o sistema SHALL recusar com `inactive_user` e auditoria `FAILED` (mesma regra do login por senha).
7. **OIDC-26** WHEN o usuário é excluído (soft delete) THEN as identidades dele SHALL deixar de autenticar (o login cria outro usuário conforme D-01, e só se o e-mail estiver livre; com e-mail ainda ocupado pelo registro excluído, responde `account_not_found`).
8. **OIDC-27** THE tabela `auth.external_identities` SHALL ter unicidade em (`provider`, `subject`) e, por usuário, no máximo uma identidade por provedor.

### P1: Google Workspace restrito por domínio ⭐ MVP

1. **OIDC-30** WHEN o provedor `google-workspace` está ligado THEN `OIDC_GOOGLE_WORKSPACE_ALLOWED_DOMAINS` (lista separada por vírgula, minúsculas) SHALL ser obrigatória.
2. **OIDC-31** WHEN `authorize` é chamado THEN o sistema SHALL enviar `hd` (o domínio, ou `*` se houver mais de um) só como dica de UI.
3. **OIDC-32** WHEN o ID token chega sem `hd` ou com `hd` fora da lista THEN o sistema SHALL recusar com `domain_not_allowed`, mesmo que o e-mail termine com um domínio permitido.

### P2: Login com Apple

1. **OIDC-40** WHEN `authorize` da Apple é chamado THEN o sistema SHALL pedir `scope=openid email name` com `response_mode=form_post`.
2. **OIDC-41** WHEN o callback da Apple chega via `POST` (form) THEN o sistema SHALL aceitar o `POST` só nessa rota/provedor e aplicar OIDC-02/03.
3. **OIDC-42** WHEN o sistema troca o `code` com a Apple THEN o `client_secret` SHALL ser um JWT ES256 assinado com `OIDC_APPLE_PRIVATE_KEY`, com `iss=OIDC_APPLE_TEAM_ID`, `sub=OIDC_APPLE_CLIENT_ID`, `aud=https://appleid.apple.com`, header `kid=OIDC_APPLE_KEY_ID`, validade ≤ 6 meses (usaremos 5 min, gerado por troca).
4. **OIDC-43** WHEN o campo `user` do form traz nome (só no primeiro login) THEN o sistema SHALL usá-lo como nome do usuário criado; WHEN não traz THEN SHALL usar a parte local do e-mail. O campo `user` SHALL nunca ser usado para e-mail/identidade (não é assinado).

### P2: Microsoft Entra ID single-tenant e multi-tenant

1. **OIDC-50** WHEN `OIDC_MICROSOFT_TENANT` é um GUID THEN o sistema SHALL usar o discovery desse tenant e SHALL exigir `iss = https://login.microsoftonline.com/<tenant>/v2.0` e `tid = <tenant>`.
2. **OIDC-51** WHEN `OIDC_MICROSOFT_TENANT` é `organizations` ou `common` THEN o sistema SHALL validar `iss` contra o modelo `https://login.microsoftonline.com/{tid}/v2.0` com o `tid` do próprio token, e SHALL exigir `tid` em `OIDC_MICROSOFT_ALLOWED_TENANT_IDS` (ou `*`, D-07).
3. **OIDC-52** WHEN `tid` é o tenant de contas pessoais (`9188040d-6c67-4c5b-b112-36a304b66dad`) THEN o sistema SHALL recusar com `tenant_not_allowed`.
4. **OIDC-53** THE identidade Entra SHALL usar `subject = <tid>:<oid>` e SHALL guardar `tenantId`.
5. **OIDC-54** THE provedor Entra SHALL não vincular por e-mail (D-04); WHEN o e-mail do token Entra já pertence a outro usuário THEN o sistema SHALL recusar com `account_not_found`. Sem `email`, usa `preferred_username` quando tem `@`.

### P3: Vincular/desvincular provedor na conta logada (adiado)

1. **OIDC-60** WHEN um usuário autenticado chama `GET /api/v1/auth/oidc/<provider>/link` THEN o sistema SHALL rodar o mesmo fluxo e, no callback, criar a identidade para o usuário da sessão (sem exigir e-mail igual).
2. **OIDC-61** WHEN o usuário remove a única forma de login (sem senha e uma identidade) THEN o sistema SHALL recusar com `409`.

---

## Casos de borda

- WHEN o mesmo callback é repetido THEN o sistema SHALL falhar com `invalid_state` (o cookie `oidc_tx` é apagado na primeira resposta) ou `invalid_token` (o provedor recusa o `code` já usado).
- WHEN dois primeiros logins simultâneos do mesmo (`provider`, `subject`) tentam criar a identidade THEN a unicidade do banco SHALL fazer um falhar, e o sistema SHALL reler a identidade e seguir com ela (sem `500`).
- WHEN o e-mail do provedor mudou desde o vínculo THEN o sistema SHALL continuar pela identidade (OIDC-20) e SHALL não alterar o e-mail do usuário.
- WHEN o discovery/JWKS do provedor está fora do ar THEN o callback SHALL responder `provider_unavailable` em até `OIDC_HTTP_TIMEOUT_MS` (default 5 s) e SHALL não afetar os outros provedores nem o login por senha.
- WHEN o `redirect` pedido é URL absoluta, `//host`, ou contém `\` THEN o sistema SHALL ignorá-lo e usar `OIDC_SUCCESS_REDIRECT_URL`.
- WHEN o ID token tem `email` com maiúsculas THEN a comparação SHALL usar `normalizeEmail` (mesma regra de `users_email_case_insensitive`).

## Varredura de dimensões implícitas

| Dimensão | Cobertura |
| --- | --- |
| Validação de entrada | `provider` ∈ chaves ligadas; `code`/`state` string ≤ 2048; `redirect` só relativo (D-09). |
| Falha parcial | Usuário + identidade criados na mesma transação; sessão só depois do usuário resolvido. |
| Idempotência / duplicidade | `state` uso único; unicidade (`provider`,`subject`) com releitura. |
| Auth e rate limit | Rotas `@Public()`; throttler global já cobre; tipo desligado responde `404` (OIDC-10, OIDC-14). |
| Concorrência | Casos de borda acima. |
| Ciclo de vida | Transação em cookie assinado com TTL de 10 min; identidade apagada em cascata com o usuário (hard delete) e ignorada com soft delete. |
| Observabilidade | Log `info`/`warn` com `provider`, `reason`, `userId`; nunca `code`, tokens ou `client_secret`; span OTel em discovery/troca. Auditoria reaproveita `LoginAttemptedEvent`. |
| Dependência externa | Timeout, cache de discovery/JWKS do cliente OIDC, erro isolado por provedor. |
| Transições de estado | Só leitura de status do usuário; sem nova transição. |

## Rastreabilidade

| ID | Story | Fase | Status |
| --- | --- | --- | --- |
| OIDC-01…05 | P1 Google | Execute | Verified |
| OIDC-10…18 | P1 Feature flag por tipo de login | Execute | Verified |
| OIDC-20…27 | P1 Identidade e vínculo | Execute | Verified |
| OIDC-30…32 | P1 Google Workspace | Execute | Verified |
| OIDC-40…43 | P2 Apple | Execute | Verified |
| OIDC-50…54 | P2 Entra ID | Execute | Verified |
| OIDC-60…61 | P3 Vincular/desvincular | - | Adiado |

**Cobertura**: 33 requisitos no MVP (OIDC-24 removido, OIDC-60/61 adiados), todos mapeados em `tasks.md`.

## Critérios de sucesso

- [ ] Os quatro provedores passam no e2e contra um servidor OIDC fake (sem rede externa no CI).
- [ ] Zero vínculo de conta com e-mail não verificado (teste por provedor).
- [ ] Token de outro tenant/domínio é recusado (`tenant_not_allowed`, `domain_not_allowed`).
- [ ] Sessão aberta via OIDC é indistinguível da sessão por senha para refresh, logout e `GET /auth/sessions`.
- [ ] Com os defaults (só senha ligada), o boot e a suíte atual não mudam.
- [ ] Boot falha com as cinco flags desligadas.
