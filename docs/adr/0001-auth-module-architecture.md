---
id: adr.auth-module
title: Architecture Decision Record - Auth Module
kind: adr
category: architecture
status: active
audience:
  - developers
  - ai-agents
tags:
  - architecture
  - adr
  - auth
  - security
  - jwt
related:
  - path: ./0007-auth-refresh-token-and-blacklist.md
    label: ADR 0007 - Refresh Token and Blacklist
    relation: extended-by
---

<!-- ai:doc id="adr.auth-module" category="architecture" kind="adr" status="active" -->
<!-- ai:tags architecture adr auth security jwt -->
<!-- ai:audience developers ai-agents -->

# ADR: Auth Module Architecture

## Contexto
O sistema necessita de um mecanismo robusto, seguro e escalável para autenticar usuários e gerenciar o acesso aos endpoints protegidos. Foi preciso decidir como estruturar a autenticação e gerenciar os segredos de segurança sem acoplar fortemente essas responsabilidades ao módulo de usuários.

## Decisões Arquiteturais
Ao analisar e estruturar o arquivo `src/auth/auth.module.ts`, as seguintes decisões foram tomadas:

1. **Uso de JWT (JSON Web Tokens)**: Optou-se por utilizar JWT para prover uma autenticação *stateless*. O access token expira em `15m`.
2. **Registro Assíncrono do JwtModule**: Foi utilizado o `JwtModule.registerAsync` em conjunto com o `ConfigModule` e `ConfigService`. Essa abordagem garante que os segredos (como o `JWT_SECRET`) sejam carregados de forma segura pelas variáveis de ambiente, prevenindo *hardcoding* e vulnerabilidades de segurança.
3. **Isolamento de Casos de Uso (DDD)**: A lógica de validação de credenciais e geração do token não fica no controller. Foi extraída para o `LoginUseCase`, aderindo ao padrão arquitetural de Use Cases do projeto.
4. **Acoplamento Intencional via UsersModule**: O `AuthModule` importa o `UsersModule` e lê usuários pela porta `USER_AUTH_READER`, a única que o `UsersModule` exporta além do `PASSWORD_HASHER`. Só o `findForLogin` carrega o hash da senha; o `findForRefresh` não. Isso mantém as fronteiras claras, onde `AuthModule` cuida apenas da segurança e delega a consulta ao módulo dono da entidade `User`. A dependência vai num sentido só: quando o `UsersModule` precisa de uma ação do Auth (revogar sessões ao remover um usuário), ele emite o evento `users.user.deleted` e o Auth escuta.
5. **Autenticação e autorização dentro do Auth**: A `JwtStrategy`, os guards e a porta `BlacklistRepository` ficam em `src/auth`. O `src/core/auth` guarda só os decorators que gravam metadados (`@Public`, `@Roles`, `@Permissions`, `@ApiKey`, `@CurrentUser`) e o tipo `UserSession`. As dependências são `Auth -> core` e `Auth -> Users`; `core` e `Users` não importam o Auth.
6. **Guards globais via `APP_GUARD`**: O `AuthModule` registra `JwtAuthGuard`, `PolicyGuard` e `ApiKeyGuard`, nesta ordem, e não é `@Global()`. Os outros módulos usam apenas os decorators do core. O `CustomThrottlerGuard` fica no `AppModule` e roda antes deles; `test/guard-order.e2e-spec.ts` garante a ordem.

```mermaid
flowchart LR
  App[AppModule] --> Auth[AuthModule]
  App --> Users[UsersModule]
  Auth --> Users
  Auth --> Core[core]
  Users --> Core
  Users -. "evento users.user.deleted" .-> Auth
```

## Consequências

### Positivas
- **Escalabilidade**: Sendo *stateless*, a aplicação pode escalar horizontalmente sem necessidade de replicar sessões (Session Affinity/Sticky Sessions).
- **Segurança**: Os segredos nunca ficam no código. Eles são injetados dinamicamente no momento da inicialização do módulo.
- **Manutenibilidade**: A separação da lógica no `LoginUseCase` facilita a criação de testes unitários mockando apenas as dependências externas.

### Negativas
- **Revogação de Tokens**: Revogar um access token antes da expiração exige consultar a blacklist a cada requisição autenticada (ver ADR 0007).

<!-- ai:doc-end id="adr.auth-module" -->
