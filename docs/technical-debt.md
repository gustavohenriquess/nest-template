---
id: project-overview.technical-debt
title: Auditoria de Padrões e Dependências Técnicas (Technical Debt)
kind: report
category: architecture
status: active
owner: product-engineering
audience:
  - developers
  - ai-agents
tags:
  - technical-debt
  - audit
  - ddd
  - solid
  - security
  - observability
  - swagger
  - zod
  - cache
  - pagination
  - naming-conventions
created_at: 2026-12-09
updated_at: 2026-12-30
related:
  - path: ../.agents/AGENTS.md
    label: Índice de Regras e Skills do Projeto
    relation: reference
  - path: ./adr/0006-core-module-architecture.md
    label: Core Module Architecture
    relation: reference
  - path: ./adr/0007-auth-refresh-token-and-blacklist.md
    label: Auth Refresh Token & Blacklist ADR
    relation: reference
  - path: ../.specs/STATE.md
    label: Estado Atual de Especificações
    relation: reference
---

<!-- ai:doc id="project-overview.technical-debt" category="architecture" kind="report" status="active" -->
<!-- ai:tags technical-debt audit ddd solid security observability swagger zod cache pagination naming-conventions -->
<!-- ai:audience developers ai-agents -->

# Auditoria de Padrões e Dependências Técnicas (Technical Debt)

> **Data da Auditoria:** 2026-12-09  
> **Última atualização de status:** 2026-12-30 (108 de 108 resolvidos: todos os P0 e P1, mais #40 a #108; coluna `resolved` da [Seção 12](#12-matriz-completa-de-erros-e-dependências-técnicas))  
> **Escopo:** Auditoria completa do repositório (`src/`, `prisma/`, `test/`, `docs/`, `.agents/`, `.specs/`, `.github/workflows/` e arquivos de configuração na raiz).

---

## 1. Sumário Executivo

<!-- ai:section id="project-overview.technical-debt.summary" category="architecture" tags="summary,metrics,severity" -->

O projeto possui uma base sólida e moderna (NestJS 11, TypeScript, Prisma 7 com driver adapter PG, Zod 4, Pino + OpenTelemetry, Redis cache por versionamento de namespace, Argon2, JWT + Refresh Token + Blacklist e cobertura unitária elevada). Contudo, a auditoria identificou **desvios críticos de segurança, bugs de contrato em runtime, violações recorrentes das próprias regras de DDD/logging/validação e drift significativo entre documentação e código**.

### Distribuição de Achados por Severidade

| Severidade | Quantidade | Principais Frentes Afetadas |
| :--- | :---: | :--- |
| **Crítica (P0)** | **9** | RBAC ausente em `Roles`/`Permissions`; log de senha em texto puro; `GET /health/cleancache` público mutando estado; `ZodValidationPipe` descartando erros de campo; `issueAuthTokens` quebrando claim paths aninhados; race condition TOCTOU no refresh; `RefreshTokenSchema` rejeitando cookie-only sem body; `Entity.equals` comparando por referência; vazamento de erro interno 500. |
| **Alta (P1)** | **32** | Paginação sem limite/validação em `Roles`/`Permissions`; ausência de Swagger em `Auth`/`Roles`/`Permissions` e falta de `addBearerAuth()` no `main.ts`; `:id` sem validação UUID; `HealthController` com `@Cache()` e sem `@SkipThrottle()`; `DomainError` com `PinoLogger` invertido e acoplado ao domínio; `application/` acoplada a `interface/dto`; inversão `core/auth` → `auth/infrastructure`; `postgres/` vs `prisma/`; `logger.config.ts` sem stdout em produção; `SimpleSpanProcessor` no OTel; `PostgresBlacklistRepository.revoke` não-idempotente; colisão de email em soft-delete; `db-helper.ts` quebrado no Prisma 7; falso positivo em E2E; CI/C4/`docs/flow/` quebrados ou desatualizados; cache stampede e Redis lento pendurando requisições. |
| **Média (P2)** | **49** | Inconsistências de contratos CRUD e status HTTP (`200` vs `204`); `CacheInterceptor` fire-and-forget e sem `user.sub`/ordenação de query; `CustomThrottlerGuard` ignorando cookie; `PolicyGuard` bypass em array vazio; `avatarUrl` impossível de limpar para `null`; over-fetching de JOINs e hashes; imports relativos profundos; entidades anêmicas e código morto; `RequestContext` vs `TraceContext` duplicados; dependências fantasmas; lacunas de E2E/unitários; divergências em guias e ADRs. |
| **Baixa (P3)** | **18** | Variáveis de 1 letra (`u`, `p`, `i`, `r`, `o`, `pid`); `EntityNotFoundError` inconsistente; `import type` e return types; `Create*Schema` vs `create*Schema`; índices redundantes no Prisma; TTLs hardcoded; `/* istanbul ignore next */` excessivo; links quebrados em `AGENTS.md`/`README.md`; `lint-staged` rodando no repo inteiro e `tsconfig` sem `strict: true`. |
| **Total** | **108** | Todos os achados numerados e priorizados de **Crítica** a **Baixa** na [Seção 12](#12-matriz-completa-de-erros-e-dependências-técnicas). |

---

## 2. Padrões Oficiais Seguidos pelo Projeto (Baseline)

<!-- ai:section id="project-overview.technical-debt.standards" category="architecture" tags="standards,ddd,solid,rules" -->

Os padrões abaixo estão estabelecidos em `.agents/rules/` e nas configurações centrais do projeto, servindo como referência para esta auditoria:

| Área | Padrão Definido | Referência |
| :--- | :--- | :--- |
| **Arquitetura** | DDD em 4 camadas (`domain/`, `application/`, `interface/`, `infrastructure/persistence/prisma/`) + princípios SOLID | `.agents/rules/architecture.md`, `.agents/rules/folder-structure.md` |
| **API & Versionamento** | Prefixo global `/api`, versionamento URI explícito (`v1`), RESTful e paginação genérica (`PaginationQueryDto` + `PaginatedResponseDto`) | `.agents/rules/api-standards.md`, `src/main.ts` |
| **Validação** | 100% **Zod** via `@UseZodSchema()` + `ZodValidationPipe` global para Body, Query e Params; proibição de `class-validator`/`class-transformer` | `.agents/rules/validation.md` |
| **Tratamento de Erros** | `DomainError` customizados em `domain/` e `application/` (proibido `HttpException` nos UseCases), traduzidos pelo `GlobalExceptionFilter` | `.agents/rules/error-handling.md` |
| **Logs & Observabilidade** | `nestjs-pino` (`PinoLogger`) estruturado + OpenTelemetry (`tracing.ts`), proibição de `console.*`, proteção contra PII, **log nível `error` obrigatório antes de `throw`** | `.agents/rules/logging.md` |
| **Nomenclatura & Imports** | `PascalCase` (classes/interfaces/tipos/enums), `camelCase` (variáveis/métodos), `kebab-case` (arquivos/pastas), aliases absolutos (`@/...`) | `.agents/rules/naming-conventions.md`, `tsconfig.json` |
| **Testes** | Unitários (`.spec.ts`) co-localizados e 100% em memória (sem Prisma real); E2E (`.e2e-spec.ts`) em `test/`; thresholds globais `87%` branches / `90%` lines, functions, statements | `.agents/rules/testing-standards.md`, `package.json` |
| **Documentação** | Frontmatter YAML + tags `ai:doc`, `ai:tags`, `ai:section`, `ai:doc-end`; diagramas Mermaid em `docs/flow/` para todo UseCase | `.agents/skills/documentation-standard/`, `.agents/skills/mermaid-flow/` |

---

## 3. Segurança e Bugs Críticos (P0 — Ação Imediata)

<!-- ai:section id="project-overview.technical-debt.critical" category="security" tags="critical,security,bugs,p0" -->

### 3.1 `RolesController` e `PermissionsController` sem proteção RBAC
- **Onde:** `src/roles/interface/controllers/roles.controller.ts:20-60` e `src/permissions/interface/controllers/permissions.controller.ts:23-66`
- **Problema:** Ambos os controllers não definem `@Roles(...)` nem `@Permissions(...)`. Como `PolicyGuard` (`src/core/auth/guards/policy.guard.ts:41-47`) libera rotas sem metadados de autorização, **qualquer usuário autenticado** consegue criar, editar e deletar papéis e permissões do sistema (confirmado nos E2Es `test/roles.e2e-spec.ts:26-33` e `test/permissions.e2e-spec.ts:24-31`).
- **Ação:** Proteger ambos os controllers com `@Roles('ADMIN')` / `@Permissions(...)` granulares (ex.: `roles:manage`, `permissions:manage`) e atualizar os testes E2E incluindo cenários `403 Forbidden`.

### 3.2 Vazamento de senha em texto puro e PII nos logs (`UpdateUserUseCase`)
- **Onde:** `src/users/application/use-cases/update-user.use-case.ts:22`
- **Evidência:** `this.logger.info({ dto }, \`Updating user with ID: \${id}\`);`
- **Problema:** Loga o objeto `dto` inteiro em nível `info`, expondo `dto.password` (texto puro) e PII (`email`, `name`), dependendo exclusivamente da configuração de redação do Pino. Violação crítica de `.agents/rules/logging.md` (item 3).
- **Ação:** Logar apenas metadados seguros (ex.: `{ userId: id, updatedFields: Object.keys(dto) }`, nunca os valores).

### 3.3 `GET /api/v1/health/cleancache` público e mutando estado via `GET`
- **Onde:** `src/health/interface/controllers/health.controller.ts:89-94`
- **Evidência:** `@Public() @Get('cleancache') @InvalidateCache()`
- **Problema:** Qualquer ator não autenticado pode forçar cache busting contínuo (DoS/degradação). Viola princípios REST (verbo `GET` provocando efeito colateral).
- **Ação:** Remover o endpoint de teste ou convertê-lo para `POST`/`DELETE` em rota `kebab-case` (`clean-cache`), protegido por `@Roles('ADMIN')` ou `@ApiKey(...)`.

### 3.4 `ZodValidationPipe` e `GlobalExceptionFilter` com contrato quebrado (erros de campo descartados)
- **Onde:** `src/core/pipes/zod-validation.pipe.ts:33-36` e `src/core/filters/global-exception.filter.ts:46-51`
- **Problema:** `ZodValidationPipe` lança `new BadRequestException({ message: 'Validation failed', errors: error.flatten().fieldErrors })` usando a chave **`errors`** e sem `error` code. O `GlobalExceptionFilter` lê `responseObj.details` e `responseObj.error`. Resultado: em todo erro de validação Zod, **`error.details` retorna sempre `null`** e `error.code` retorna `"Validation failed"` em vez de `ErrorCode.VALIDATION_ERROR` (`APP-002`).
- **Ação:** Padronizar o payload lançado pelo `ZodValidationPipe` para `{ error: ErrorCode.VALIDATION_ERROR, message: 'Validation failed', details: z.flattenError(error).fieldErrors }`.

### 3.5 Bug em `issueAuthTokens` para claim paths aninhados (`AUTH_ROLES_CLAIM_PATH` / `AUTH_PERMISSIONS_CLAIM_PATH`)
- **Onde:** `src/auth/application/helpers/issue-auth-tokens.helper.ts:31-34,49-55`
- **Problema:** O helper grava `[rolesPath]: roleNames` como chave plana no payload JWT, mas `JwtStrategy.validate` (`src/core/auth/strategies/jwt.strategy.ts:56-62`) lê os claims via `getByPath(payload, rolesPath, [])` (`path.split('.')`). Se o path configurado for aninhado (ex.: `realm_access.roles`), a autorização retorna `[]` e quebra completamente.
- **Ação:** Criar um helper simétrico `setByPath(payload, path, value)` (com proteção contra prototype pollution) e adicionar testes unitários dedicados para `issue-auth-tokens.helper.ts`.

### 3.6 Race condition (TOCTOU) e rotação não-atômica em `RefreshTokenUseCase`
- **Onde:** `src/auth/application/use-cases/refresh-token.use-case.ts:38-89` e `src/auth/infrastructure/persistence/postgres/postgres-refresh-token.repository.ts:55-60`
- **Problema:** `findByToken` verifica `isRevoked === false`, seguido separadamente por `revoke(id)` e `issueAuthTokens(...)` sem transação nem update condicional (`where: { id, isRevoked: false }`). Duas requisições simultâneas passam na checagem, burlam a detecção de reuso e emitem dois pares válidos; se a criação do novo token falhar, o antigo já foi revogado.
- **Ação:** Tornar a rotação atômica com `$transaction` + `updateMany({ where: { id, isRevoked: false }, data: { isRevoked: true } })` verificando `count === 1`.

### 3.7 `RefreshTokenSchema` rejeita `POST /auth/refresh` e `POST /auth/logout` sem body (cookie-only)
- **Onde:** `src/auth/interface/dto/refresh-token.dto.ts:4-11` e `src/auth/interface/controllers/auth.controller.ts:93-99,118-125`
- **Problema:** Quando um cliente envia cookies `HttpOnly` sem corpo JSON, o Express passa `req.body = undefined` ao `ZodValidationPipe`. Como `RefreshTokenSchema` é `z.object({...})` sem `.optional().default({})`, a requisição falha com `400 Bad Request` antes de ler o cookie. Além disso, o token extraído do cookie não é validado.
- **Ação:** Alterar o schema para `z.object({ refreshToken: z.string().min(1).optional() }).optional().default({})` e validar o token resolvido (body ou cookie).

### 3.8 `Entity.equals()` compara `UniqueEntityId` por referência de objeto
- **Onde:** `src/core/entities/entity.ts:21`
- **Evidência:** `if (entity.id === this._id) { return true; }`
- **Problema:** Compara instâncias de `UniqueEntityId` via `===` em vez de `entity.id.equals(this._id)`. Duas instâncias distintas com o mesmo UUID retornam `false`.
- **Ação:** Substituir por `if (entity.id.equals(this._id)) return true;`.

### 3.9 Vazamento de mensagens internas em erros HTTP 500
- **Onde:** `src/core/filters/global-exception.filter.ts:60-62`
- **Evidência:** `else if (exception instanceof Error) { message = exception.message; }`
- **Problema:** Qualquer erro não tratado (Prisma, SQL, driver, biblioteca) tem `exception.message` exposto diretamente na resposta HTTP ao cliente.
- **Ação:** Retornar `'An unexpected error occurred'` para exceções 500 em produção (e mapear erros conhecidos do Prisma como `P2002` → `409` e `P2025` → `404` quando aplicável).

---

## 4. Controllers: Paginação, Validação Zod, Cache, Auth e Swagger

<!-- ai:section id="project-overview.technical-debt.controllers" category="interface" tags="controllers,pagination,zod,cache,auth,swagger" -->

### Matriz Comparativa de Conformidade por Controller

| Controller | Versionamento | Auth / RBAC | Paginação Zod | Validação `:id` (UUID) | Cache (`@Cache` / `@InvalidateCache`) | Swagger Completo | Status HTTP REST |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `UsersController` | ✅ `v1` | ✅ `@Roles('ADMIN')` | ⚠️ Usa DTO, ignora `sortBy`/`sortOrder` | ❌ Sem validação | ⚠️ Namespace implícito | ⚠️ Faltam `@ApiBearerAuth`, `@ApiParam`, erros | ✅ `204` no DELETE |
| `RolesController` | ✅ `v1` | ❌ **Sem RBAC** | ❌ `ParseIntPipe` (sem max/min) | ❌ Sem validação | ❌ Ausente | ❌ **Zero Swagger** | ❌ `200` no DELETE |
| `PermissionsController` | ✅ `v1` | ❌ **Sem RBAC** | ❌ `ParseIntPipe` (sem max/min) | ❌ Sem validação | ❌ Ausente | ❌ **Zero Swagger** | ❌ `200` no DELETE |
| `AuthController` | ✅ `v1` | ✅ `@Public()` / JWT | N/A | N/A | N/A | ❌ **Zero Swagger** | ✅ `200`/`204` |
| `AuthCleanupController` | ✅ `v1` | ✅ `@ApiKey(...)` | N/A | N/A | N/A | ✅ Completo | ✅ `200` |
| `HealthController` | ✅ `v1` | ❌ `/integrations` e `/cleancache` públicos | N/A | N/A | ❌ `@Cache()` em health checks! | ⚠️ Contradiz `@Public`+`@ApiBearerAuth`; sem doc em `cleancache` | ❌ `GET` mutando cache |

### Pendências Técnicas Detalhadas

1. **Swagger Global (`src/main.ts:58-72`) e DTOs de Envelope (`src/core/dto/api-response.dto.ts`):**
   - **[Alta]** `DocumentBuilder` não chama `.addBearerAuth()` nem `.addCookieAuth()` — o botão `Authorize` para JWT no Swagger UI não existe, apesar de `persistAuthorization: true`.
   - **[Média]** Swagger `/docs` fica exposto em produção sem flag/guard de ambiente (`NODE_ENV !== 'production'`).
   - **[Média]** `MetaDto` e `ErrorDetailDto` (`src/core/dto/api-response.dto.ts:3-35`) omitem `statusCode`, `correlationId` e `cached` retornados em runtime por `TransformInterceptor` e `GlobalExceptionFilter`.
2. **Paginação (`Roles`, `Permissions`, `Users`):**
   - **[Alta]** `RolesController` (`src/roles/interface/controllers/roles.controller.ts:38-44`) e `PermissionsController` (`src/permissions/interface/controllers/permissions.controller.ts:41-47`) não usam `PaginationQueryDto`, permitindo `limit=1000000` (DoS/OOM), `page <= 0` (500 Prisma) e `limit=0` (`Infinity`/`NaN`).
   - **[Média]** `PrismaRoleRepository.findAll` (`src/roles/infrastructure/persistence/prisma/prisma-role.repository.ts:56-60`) e `PrismaPermissionRepository.findAll` (`src/permissions/infrastructure/persistence/prisma/prisma-permission.repository.ts:40`) não definem `orderBy`, causando paginação não-determinística no PostgreSQL.
   - **[Média]** `GetUsersUseCase` (`src/users/application/use-cases/get-users.use-case.ts:17-28`) e `PrismaUserRepository.findAll` (`src/users/infrastructure/persistence/prisma/prisma-user.repository.ts:34`) aceitam `sortBy`/`sortOrder` no `PaginationQueryDto` mas os ignoram (hardcode `orderBy: { createdAt: 'desc' }`).
3. **Validação Zod:**
   - **[Alta]** Todos os 9 endpoints `:id` em `UsersController`, `RolesController` e `PermissionsController` aceitam `@Param('id') id: string` sem validação Zod de UUID.
   - **[Média]** `CreateUserSchema` (`src/users/interface/dto/user.dto.ts:6-16`) aceita `avatarUrl` e `status`, mas `CreateUserDto` os omite e `CreateUserUseCase` ignora ambos; campos `.nullable()` em `user.dto.ts`, `role.dto.ts` e `permission.dto.ts` não são tipados como `string | null` nos DTOs.
4. **Cache (`src/core/cache/interceptors/cache.interceptor.ts` e `HealthController`):**
   - **[Alta]** `HealthController` (`src/health/interface/controllers/health.controller.ts:45,67`) aplica `@Cache()` em endpoints de liveness/readiness e não aplica `@SkipThrottle()` — probes podem receber `429` ou `200 OK` cacheado durante queda de banco/Redis.
   - **[Média]** `CacheInterceptor` (`src/core/cache/interceptors/cache.interceptor.ts:64,91`) dispara `incrementNamespaceVersion` e `set` como *fire-and-forget* (`void (async () => ...)`) — race condition de leitura stale após escrita.
   - **[Média]** `CacheInterceptor` (`cache.interceptor.ts:76-77`) não ordena chaves de `req.query` (`?a=1&b=2` ≠ `?b=2&a=1`), não verifica `context.getType() !== 'http'` e não suporta escopo por usuário (`user.sub`), criando risco de vazamento cross-user caso usado em rotas autenticadas personalizadas.
   - **[Média]** `UsersController` usa `@Cache()`/`@InvalidateCache()` sem namespace explícito; `RolesController` e `PermissionsController` não usam cache.
5. **Auth, Throttler, Cookies e `TransformInterceptor`:**
   - **[Alta]** `HealthController` (`src/health/interface/controllers/health.controller.ts:66-70`) combina `@Public()` e `@ApiBearerAuth()` em `GET /health/integrations`, expondo detalhes internos de infraestrutura sem autenticação.
   - **[Média]** `CustomThrottlerGuard` (`src/core/auth/guards/custom-throttler.guard.ts:80-92`) lê JWT apenas do header `Authorization: Bearer`, ignorando o cookie `accessToken` (usuários via cookie sofrem limite global de 10 req/min por IP) e popula `req.user` sem checar a blacklist. Usa string mágica `'THROTTLER:MODULE_OPTIONS'` (linha 39).
   - **[Média]** `PolicyGuard` (`src/core/auth/guards/policy.guard.ts:62-65`): `requiredPermissions?.every(...)` retorna `true` se `@Permissions()` for passado vazio (`[]`), gerando bypass de `@Roles(...)`.
   - **[Média]** `AuthController` (`src/auth/interface/controllers/auth.controller.ts:35,56-59,98-100,124-126`) lê `process.env.NODE_ENV` diretamente (sem `ConfigService`), não restringe `path` no cookie `refreshToken` (enviado em todas as rotas da API), duplica extração de cookie entre `refresh()` e `logout()`, e expõe `refreshToken` no body mesmo usando cookie `HttpOnly`.
   - **[Média]** `TransformInterceptor` (`src/core/interceptors/transform.interceptor.ts:28,51`) lê `response.statusCode` antes de `next.handle()`, envolve respostas `204` (`undefined`) e usa property injection (`@Inject(Reflector)`).
   - **[Média]** `HealthController` (`src/health/interface/controllers/health.controller.ts:61-62`) usa limites de memória hardcoded em **8 GB** (`8000 * 1024 * 1024`), tornando o check ineficaz.

---

## 5. Logs, Observabilidade e Tratamento de Erros

<!-- ai:section id="project-overview.technical-debt.observability" category="observability" tags="logging,pino,otel,errors,domain-error" -->

### 5.1 `DomainError`: assinatura invertida do Pino e acoplamento de infraestrutura no domínio
- **Onde:** `src/core/errors/domain.error.ts:1-49` (em especial linhas `1, 8, 10, 17-21`)
- **Problemas identificados:**
  1. **[Alta — Bug de Log Estruturado]** Na linha 10 (`if (logger) logger.error(message, { code });`), a ordem dos argumentos está **invertida** para `PinoLogger`. O Pino exige `logger.error({ code }, message)`. Na forma atual, `{ code }` é tratado como argumento de formatação printf e descartado do JSON estruturado em **todos** os UseCases do projeto que passam `this.logger` para `DomainError`.
  2. **[Alta — Violação de DDD/Clean Architecture]** A classe base de erro do **domínio** (`DomainError`) importa diretamente `PinoLogger` de `nestjs-pino` (infraestrutura) e armazena `public readonly logger?: PinoLogger` na instância da exceção — violando `.agents/rules/architecture.md` (item 1).
  3. **[Baixa — Nomenclatura e Consistência em L17]** `EntityNotFoundError` (linha 17) é a única subclasse com prefixo `Entity` (contrastando com `ConflictError`, `UnauthorizedError`, `ForbiddenError`, `BusinessRuleError`), embora seja lançada para qualquer recurso não encontrado; e recebe `message: string` livre em vez de factory/assinatura semântica (ex.: `NotFoundError` ou `ResourceNotFoundError(resource, identifier)`).
- **Ação:** Remover `PinoLogger` de `DomainError`, centralizar o log estruturado antes do `throw` (ou em `GlobalExceptionFilter` com metadados estruturados no próprio `DomainError`, como `context?: Record<string, unknown>`) e padronizar a nomenclatura das subclasses.

### 5.2 Violações da regra "Log antes de lançar exceções" (`.agents/rules/logging.md` item 4)
- **[Alta]** `src/roles/application/use-cases/update-role.use-case.ts:9-25` — não injeta `PinoLogger` e lança `EntityNotFoundError` (L17) e `ConflictError` (L23) sem nenhum log.
- **[Alta]** `src/auth/interface/controllers/auth.controller.ts:103` — lança `UnauthorizedException('Refresh token is required')` sem log.
- **[Alta]** Todos os 5 Health Indicators (`src/health/application/indicators/{bigquery,prisma,pubsub,redis,storage}.health.ts`) — lançam `HealthCheckError` sem registrar log de erro; `redis.health.ts:31` ainda engole a exceção original (`catch { isHealthy = false; }`).
- **[Média]** `src/auth/application/use-cases/logout.use-case.ts` — não registra nenhum log estruturado de auditoria/observabilidade no logout.

### 5.3 Uso inconsistente de `Logger` nativo do NestJS e `console.*`
- **[Média]** Serviços de infraestrutura usam `new Logger(...)` de `@nestjs/common` em vez de `@InjectPinoLogger()` / `PinoLogger`:
  - `src/core/filters/global-exception.filter.ts:28`
  - `src/core/cache/cache.service.ts:8`
  - `src/core/infrastructure/lifecycle.service.ts:6`
  - `src/core/infrastructure/persistence/prisma/prisma.service.ts:11`
  - `src/core/infrastructure/gcp/{bigquery,pubsub,storage}.service.ts:6`
  - `src/health/application/listeners/pubsub-listener.example.ts:12` (também loga payload bruto em L51 com risco de PII).
- **[Média]** `src/main.ts:23,27` chama `logger.error('Unhandled Rejection', { promise, reason })` usando assinatura incompatível com o wrapper `Logger` do NestJS, e `uncaughtException` não encerra o processo de forma segura.
- **[Média]** `test/utils/db-helper.ts:19,22,47` usa `console.log`/`console.error` (proibido por `logging.md` item 2).

### 5.4 Configuração de Pino (`logger.config.ts`) e OpenTelemetry (`tracing.ts`)
- **[Alta]** `src/core/config/logger.config.ts:52-87`: quando `NODE_ENV === 'production'`, `pino-pretty` é removido e **só resta `pino-opentelemetry-transport`** — nenhum log é emitido em `stdout`/`stderr`. Em ambientes containerizados (Cloud Run, GKE, Docker) ou se o coletor OTLP falhar, a aplicação fica completamente cega.
- **[Alta]** `src/tracing.ts:73`: utiliza `SimpleSpanProcessor(traceExporter)` em vez de `BatchSpanProcessor(traceExporter)`, exportando spans de forma síncrona um a um (alto impacto de latência e CPU em produção).
- **[Média]** `src/tracing.ts:55` e `src/core/config/logger.config.ts:82`: não existe flag `OTEL_ENABLED`; ambos tentam enviar traces/métricas/logs para `http://localhost:4318` mesmo em ambiente local ou de testes E2E sem coletor rodando.
- **[Média]** `src/core/config/logger.config.ts:39-44`: `redact.paths` cobre `authorization` e `cookie`, mas **não redacta `req.headers['x-api-key']`** (usado pelo `ApiKeyGuard`).
- **[Baixa]** `src/core/config/logger.config.ts:5-6,34-36`: `serializers: { serialized: maskValue }` é código morto — `serialized` não é chave padrão do `pino-http`.
- **[Média]** Duplicação de `AsyncLocalStorage`: `RequestContext` (`src/core/infrastructure/context/request-context.ts`, com campo `requestId` nunca usado) e `TraceContext` (`src/core/utils/trace-context.ts`) mantêm **dois** `AsyncLocalStorage` e **dois** middlewares separados (`ContextMiddleware` + `CorrelationIdMiddleware`), podendo ser unificados em um único contexto. Além disso, `ContextMiddleware` (`context.middleware.ts:7`) tem parâmetro `req` não utilizado sem prefixo `_`, e `request-context.ts:1` usa `'async_hooks'` sem prefixo `node:` (enquanto `trace-context.ts:1` usa `'node:async_hooks'`).

---

## 6. Estrutura de Pastas, Modelagem DDD e Princípios SOLID

<!-- ai:section id="project-overview.technical-debt.ddd" category="architecture" tags="ddd,solid,folder-structure,coupling" -->

### 6.1 Violações da Estrutura de Pastas (`.agents/rules/folder-structure.md`)
- **[Alta]** `src/auth/infrastructure/persistence/postgres/postgres-*.repository.ts` — usa pasta `postgres/` e prefixo `postgres-*`, mas a implementação usa `PrismaService` e a regra oficial padroniza `infrastructure/persistence/prisma/prisma-<nome>.repository.ts` (adotado em `users`, `roles`, `permissions`).
- **[Alta]** `src/health/` — não possui camada `infrastructure/`. Os 5 health indicators acoplados a Prisma, Redis e SDKs GCP (`src/health/application/indicators/*.health.ts`) e `HealthIntegrationsService` vivem dentro de `application/`.
- **[Média]** `src/auth/domain/` utiliza subpastas (`entities/`, `events/`, `repositories/`), enquanto `users/`, `roles/` e `permissions/` usam layout flat (`domain/*.entity.ts`, `domain/*.repository.ts`). Convém oficializar o padrão com subpastas em `folder-structure.md` (mais escalável) ou padronizar todos os módulos.

### 6.2 Violações de Isolamento de Camadas e Inversão de Dependência (DIP)
- **[Alta] `application/` depende de `interface/dto/` em 16 UseCases:**
  - Todos os 15 UseCases de `src/users/`, `src/roles/` e `src/permissions/` importam `Create*Dto`, `Update*Dto` e retornam `*ResponseDto` (classes decoradas com `@ApiProperty` do Swagger).
  - `src/auth/application/use-cases/login.use-case.ts:8` importa `LoginDto` diretamente da camada `interface/`.
  - **Impacto:** Acopla a camada de aplicação à camada HTTP/Swagger, dificultando reutilização em workers, CLI ou eventos.
- **[Alta] Acoplamento invertido `core` → `auth` e providers duplicados:**
  - `src/core/auth/auth.module.ts:12-13` e `src/core/auth/strategies/jwt.strategy.ts:14-17` importam `BLACKLIST_REPOSITORY` e `PostgresBlacklistRepository` diretamente de `@/auth/...`.
  - `src/auth/auth.module.ts:26-33,41,51-58` importa `AuthModule` (que já exporta `JwtModule` e `BLACKLIST_REPOSITORY`), mas re-registra outro `JwtModule.registerAsync` (com `expiresIn: '15m'` hardcoded) e instancia um **segundo** `PostgresBlacklistRepository` separado apenas para o token `CLEANABLE_TOKEN_REPOSITORIES`.
- **[Alta] Acoplamento de `application/` a bibliotecas de infraestrutura:**
  - `src/auth/application/use-cases/login.use-case.ts:6` e `src/users/application/use-cases/{create,update}-user.use-case.ts` importam `argon2` diretamente (deveria existir uma interface `PasswordHasher` injetada).
  - `src/auth/application/services/auth-cleanup.service.ts:2` acopla `@Cron` (`@nestjs/schedule`) na camada `application`; `login-audit.listener.ts:2` acopla `@OnEvent` (`@nestjs/event-emitter`).
- **[Média] Acoplamento direto entre módulos de domínio:**
  - `src/auth/` importa diretamente `@/users/domain/user.entity` e `@/users/domain/user.repository`.
  - `src/roles/domain/role.entity.ts:1` importa `Permission` de `@/permissions/domain/permission.entity`, enquanto `src/users/domain/user.entity.ts:7-18` redefine interfaces paralelas `UserRole` e `UserPermission`.

### 6.3 Modelagem de Domínio, SOLID e Código Morto
- **[Média] Classes base DDD não adotadas e entidades anêmicas:** `src/core/entities/{entity,unique-entity-id,value-object}.ts` existem no core, mas `User`, `Role` e `Permission` são DTOs mutáveis com `Object.assign(this, partial/props)` e zero validação de invariantes.
- **[Média] Código morto em `auth/` e `health/`:**
  - `LoginAudit` (`src/auth/domain/entities/login-audit.entity.ts`) nunca é instanciada em produção (`LoginAuditRepository.logAttempt` recebe `LoginAuditData`).
  - `RefreshToken.revoke()` (`src/auth/domain/entities/refresh-token.entity.ts:52-54`) nunca é chamado em produção.
  - `src/health/application/listeners/pubsub-listener.example.ts` é arquivo de exemplo em `src/` de produção (provider comentado em `health.module.ts:13,25`), com `void` em promise dentro de `try/catch` (L36 — rejeição não capturada) e `message.ack()` no `catch` (L56 — engole falhas).
- **[Alta] Contratos de repositório assimétricos:**
  - `UserRepository.findAll` retorna `{ users, total }`, `RoleRepository.findAll` retorna `{ roles, total }` e `PermissionRepository.findAll` retorna `{ permissions, total }` (em vez de `{ items, total }`).
  - `RoleRepository.create/update` (`src/roles/domain/role.repository.ts:13-17`) recebe `permissionIds?: string[]` fora da entidade `Role`.
  - `RefreshTokenRepository.create(tokenHash, userId, jti, expiresAt)` usa 4 argumentos posicionais enquanto `findByToken` retorna a entidade `RefreshToken`.
- **[Média] SOLID / DI em `health/` e `auth/`:**
  - `HealthIntegrationsService` (`src/health/application/services/health-integrations.service.ts:16-49`) mistura property injection (`@Inject(PrismaService)`) com constructor injection (10 dependências no total) e os indicators têm assinaturas inconsistentes (`RedisHealthIndicator.isHealthy(key)` vs `isHealthy(key, service)` nos demais).
  - `HealthModule` (`src/health/health.module.ts:28-57`) instancia `BigQueryService`, `PubSubService` e `StorageService` com fallback `'primary-project-id'` mesmo quando `*_ENABLED=false`.
  - `RolesModule` (`src/roles/roles.module.ts:13`) e `PermissionsModule` (`src/permissions/permissions.module.ts:13`) importam `PrismaModule` redundantemente (já é `@Global()`).
  - `issueAuthTokens` (`src/auth/application/helpers/issue-auth-tokens.helper.ts:23-28`) é uma função procedural que exige passar 3 dependências injetáveis em toda chamada, inflando os construtores de `LoginUseCase` e `RefreshTokenUseCase` (poderia ser um `TokenIssuerService` injetável).

---

## 7. Convenções de Nomenclatura, Variáveis e Imports

<!-- ai:section id="project-overview.technical-debt.naming" category="code-quality" tags="naming,imports,clean-code,typescript" -->

### 7.1 Variáveis, Parâmetros e Símbolos com Nomes Ruins ou Inconsistentes

| Sev. | Arquivo e Linha | Símbolo / Evidência | Problema |
| :--- | :--- | :--- | :--- |
| Média | `src/auth/domain/events/user-logged-in.event.ts:1-27` | `UserLoggedInEvent` / `'auth.user.logged_in'` | Nome enganoso: dispara também para falhas de login (`status: 'FAILED'`, `userId: null`). Deveria ser `LoginAttemptedEvent` ou eventos distintos. |
| Média | `src/auth/interface/dto/login.dto.ts:5-6`, `refresh-token.dto.ts:5` | `'E-mail inválido'`, `'A senha é obrigatória'`, `'Refresh token inválido'` | Mistura PT-BR (DTOs) com EN (UseCases/Controllers/Core), gerando respostas HTTP bilíngues. |
| Média | `src/core/auth/interfaces/user-session.interface.ts:1` | `export class UserSession` | Arquivo está em `interfaces/*.interface.ts`, mas declara uma `class` com non-null assertions (`!`). |
| Média | `src/core/infrastructure/persistence/prisma/prisma-service.interface.ts:1` | `interface IPrismaService` | Prefixo húngaro `I` fora do padrão do projeto (`UserRepository`, `BlacklistRepository`, etc.). |
| Baixa | `src/core/errors/domain.error.ts:17` | `EntityNotFoundError` | Prefixo `Entity` inconsistente com `ConflictError`, `UnauthorizedError`, `ForbiddenError`, `BusinessRuleError`. |
| Baixa | `src/health/interface/controllers/health.controller.ts:59,85,90,92` | `handle()`, `handleIntegrations()`, `handleCache()`, `@Get('cleancache')` | Nomes genéricos/enganosos (`handleCache` limpa cache) e rota `cleancache` fora de `kebab-case`. |
| Baixa | `src/auth/application/helpers/issue-auth-tokens.helper.ts:8` vs `logout.use-case.ts:10` | `ACCESS_TOKEN_TTL_FALLBACK_MS` vs `ACCESS_TOKEN_FALLBACK_TTL_MS` | Constante duplicada com ordem de palavras trocada. |
| Baixa | `src/auth/auth.module.ts:62` | `AuthFeatureModule` em `auth.module.ts` | Colisão conceitual com `src/core/auth/auth.module.ts` (`AuthModule`). |
| Baixa | `src/users/interface/dto/user.dto.ts:6,14,19` vs `role.dto.ts:7,13` e `permission.dto.ts:6,11` | `CreateUserSchema` (`PascalCase`) vs `createRoleSchema` (`camelCase`) | Convenção divergente de nomenclatura para schemas Zod. |
| Baixa | `src/users/domain/user.entity.ts:33` vs `role.entity.ts:11`, `permission.entity.ts:8` | `constructor(partial: ...)` vs `constructor(props: ...)` | Parâmetro de construtor inconsistente entre entidades. |
| Baixa | `src/auth/domain/entities/login-audit.entity.ts:8` e `login-audit.repository.ts:6` | `status: string` | Tipo genérico `string` em vez do union `LoginAuditStatus` (`'SUCCESS' | 'FAILED'`). |
| Baixa | `src/health/application/indicators/*.health.ts` | `prisma.health.ts` vs `class PrismaHealthIndicator` | Nome de arquivo não reflete o sufixo `-indicator`. |
| Baixa | Vários arquivos (`prisma-user.repository.ts:37`, `prisma-role.repository.ts:14,81`, `role.dto.ts:66`, `get-roles.use-case.ts:19`, `get-permissions.use-case.ts:22`, `issue-auth-tokens.helper.ts:36-41`, `tracing.ts:25-35`, `main.ts:38`, `value-object.ts:8`, `get-by-path.helper.ts:5,14`) | `u`, `p`, `pid`, `i`, `r`, `o`, `vo`, `obj`, `prop`, `data` | Abreviações crípticas de 1–3 letras (inclusive `i` representando entidade `Role`/`Permission` em vez de índice) e `data` genérico para entidades Prisma em `roles`/`permissions`. |

### 7.2 Imports Relativos Longos, `import type` e `any` em Produção
- **[Média] Imports relativos violando `.agents/rules/naming-conventions.md` (item 4):**
  - `src/app.module.ts:8-25` e `src/tracing.ts:17` (`./core/...`, `./users/...`).
  - `src/core/` inteiro usa `../` e `../../` (ex.: `jwt.strategy.ts:12-13`, `global-exception.filter.ts:17-20`, `logger.config.ts:3`, `lifecycle.service.ts:2`, `request-context.ts:2`).
  - `src/users/`, `src/roles/`, `src/permissions/` usam `../../../domain/...` nos repositórios Prisma e `../../application/...`, `../../domain/...`, `../../interface/...` em todos os controllers e 15 UseCases.
  - `src/health/interface/controllers/health.controller.ts:2,15` (`../../../core/...`, `../../application/...`) e `health-integrations.service.ts:2-6`.
- **[Média] Uso de `any` e `eslint-disable` em código de produção:**
  - `src/users/infrastructure/persistence/prisma/prisma-user.repository.ts:93-94`: `mapToDomain(prismaUser: any)` com `/* eslint-disable ... */`.
  - `src/roles/infrastructure/persistence/prisma/prisma-role.repository.ts:11-18`: `mapToDomain(data: any)` e `(p: any)` com `/* eslint-disable ... */`.
  - Deveriam usar tipos fortes gerados pelo Prisma (`Prisma.UserGetPayload<...>`, `Prisma.RoleGetPayload<...>`).
- **[Baixa] Inconsistência de `import type` (`isolatedModules: true`):**
  - Diversos arquivos em `src/auth/`, `src/health/` e `src/users/` importam interfaces/tipos sem `import type` (ex.: `login-audit.repository.ts:1`, `refresh-token.repository.ts:1`, `postgres-*.repository.ts`, `issue-auth-tokens.helper.ts:2-3,6`, `user.repository.ts:1`, `*.health.ts`).

---

## 8. Banco de Dados (Prisma), Performance, Config e Dependências

<!-- ai:section id="project-overview.technical-debt.database-config" category="infrastructure" tags="prisma,database,performance,config,dependencies" -->

### 8.1 Prisma Schema & Integridade de Dados (`prisma/schema/auth.prisma`)
- **[Alta] Colisão de e-mail com usuário soft-deleted gera HTTP 500 (`P2002`):** `User.email` é `@unique` global (`auth.prisma:12`), mas `PrismaUserRepository` filtra `deletedAt: null` (`prisma-user.repository.ts:51`). Tentar recriar/atualizar com e-mail de usuário deletado passa na checagem do UseCase e explode com `P2002`.
- **[Alta] Soft-delete de `User` não revoga `RefreshToken`s:** `DeleteUserUseCase` (`src/users/application/use-cases/delete-user.use-case.ts:18-25`) marca `deletedAt` mas deixa `RefreshToken`s ativos no banco.
- **[Alta] Hard-delete de `Role` e `Permission` sem proteção de uso/integridade:** `DeleteRoleUseCase` e `DeletePermissionUseCase` permitem deletar papéis atribuídos a usuários ou papéis críticos do sistema (ex.: `ADMIN`).
- **[Alta] `permissionIds` inexistentes em `Role` explodem com `P2025` (HTTP 500):** `PrismaRoleRepository.create/update` (`prisma-role.repository.ts:25-27,80-82`) executa `connect`/`set` sem validar se os IDs existem.
- **[Alta] `PostgresBlacklistRepository.revoke` não-idempotente (`P2002`):** `postgres-blacklist.repository.ts:22` usa `create()` em `jti @unique`; chamadas simultâneas de logout causam erro 500 (deveria usar `upsert`). Além disso, `isRevoked` (L15) usa `findFirst` em coluna `@unique`.
- **[Alta] `user.password!` non-null assertion + timing side-channel no login:** `src/auth/application/use-cases/login.use-case.ts:71-81` não valida existência do hash antes de `argon2.verify(user.password!, ...)` e retorna imediatamente quando `!user`, permitindo enumeração de e-mails por tempo de resposta.
- **[Média] Bug ao limpar `avatarUrl` para `null`:** `src/users/application/use-cases/update-user.use-case.ts:48` usa `dto.avatarUrl ?? user.avatarUrl`, impedindo apagar o avatar enviando `null` (deveria testar `!== undefined`).
- **[Média] Ownership e status em `Auth`:**
  - `LogoutUseCase` (`src/auth/application/use-cases/logout.use-case.ts:37-45`) não valida `storedToken.userId === input.userId`.
  - `LoginUseCase:83` e `RefreshTokenUseCase:73` checam `user.status !== UserStatus.ACTIVE` em vez de `user.isActive` (que também checa `!this.deletedAt`).
- **[Média] Mass assignment / poluição de objeto em `Role`/`Permission`:** `new Role(dto)` (`create-role.use-case.ts:23`) copia `permissionIds` para a entidade via `Object.assign`; `update-role.use-case.ts:27` e `update-permission.use-case.ts:36` passam `dto` diretamente ao repositório; `PrismaUserRepository.update/delete` (`prisma-user.repository.ts:71,85`) não incluem `deletedAt: null` no `where`.
- **[Média] Over-fetching e índices faltantes/redundantes:**
  - `CreateUserUseCase:22` e `UpdateUserUseCase:31` executam `findWithRolesAndPermissions` (3 JOINs) só para verificar unicidade de e-mail.
  - `PrismaUserRepository.findAll/findById` trafegam o hash Argon2 `password` sem necessidade (`select` omitido).
  - Índices **faltantes**: `RefreshToken(expiresAt)` (usado pelo `cleanupExpired`) e `User(deletedAt, createdAt)`.
  - Índices **redundantes**: `@@index([token])` em `RefreshToken.token @unique` (`auth.prisma:60`) e `@@index([jti])` em `BlacklistedToken.jti @unique` (`auth.prisma:72`).
  - Nomenclatura de tabelas inconsistente no Postgres: `User`, `Role`, `Permission` sem `@@map` (PascalCase) vs `refresh_tokens`, `blacklisted_tokens`, `login_audits` (`snake_case`). `LoginAudit.status` como `String` livre em vez de `enum`.
- **[Média] `AuthCleanupService` (`src/auth/application/services/auth-cleanup.service.ts:19-45`):** Cron roda sem distributed lock (executa em todas as réplicas) e o loop sequencial interrompe a limpeza dos próximos repositórios caso um deles falhe.

### 8.2 Configuração, Variáveis de Ambiente e Pacotes (`package.json`, `.env.example`, `env.schema.ts`, `tsconfig.json`)
- **[Alta] Erro de sintaxe em `.env.example:69`:** `CLEANUP_API_KEY = 'test-cleanup-api-key-123456';` contém espaços ao redor de `=`, aspas simples e ponto e vírgula `;` no final.
- **[Média] `src/core/config/env.schema.ts`:**
  - Exige `GCP_PRIMARY_PROJECT_ID`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` mesmo quando GCP está desabilitado ou quando apenas `DATABASE_URL` é usado.
  - Repete o bloco `.preprocess(...)` 4 vezes para booleanos (violação DRY).
  - Usa `result.error.format()` (L85), deprecated no Zod v4 (assim como `error.flatten()` e `zod.ZodSchema` em `zod-validation.pipe.ts`).
  - Não valida `NODE_ENV` nem parametriza TTLs de auth (atualmente hardcoded em `15m` e `7d` em 3 arquivos).
- **[Média] `src/main.ts:74`:** Lê `process.env.PORT ?? 3000` diretamente em vez de `configService.get<number>('PORT')`.
- **[Média] Dependências fantasmas (usadas sem declaração em `package.json`):**
  - `@opentelemetry/sdk-trace-base` importado em `src/tracing.ts:8` (não listado em `dependencies`).
  - `dotenv` importado em `prisma/seed.ts:4` (não listado em `dependencies` nem `devDependencies`).
- **[Baixa] Configurações de build/qualidade:**
  - `tsconfig.json` não habilita `"strict": true` (faltam `strictFunctionTypes`, `strictPropertyInitialization`, `useUnknownInCatchVariables`, `noImplicitThis`).
  - `eslint.config.mjs:20` define `sourceType: 'commonjs'` enquanto `tsconfig.json:3` usa `"module": "nodenext"`.
  - `package.json:142-143`: `coveragePathIgnorePatterns` lista `<rootDir>/app.controller.ts` e `<rootDir>/app.service.ts` (arquivos inexistentes).
  - `package.json:159-165`: `lint-staged` executa `npm run lint` e `npm run format` no projeto **inteiro** a cada commit em vez de apenas nos arquivos staged; `npm run lint` usa `--fix` diretamente (muta arquivos durante verificação).
  - `package.json:99`: `standard-version` está arquivado/deprecated.

---

## 9. Testes Automatizados (Unitários & E2E)

<!-- ai:section id="project-overview.technical-debt.testing" category="testing" tags="tests,jest,e2e,coverage" -->

> **Ponto Positivo:** Todos os testes unitários (`.spec.ts`) respeitam `.agents/rules/testing-standards.md` — nenhum instancia `PrismaService` ou banco real.

- **[Alta] 4 testes unitários passam argumento extra inexistente ao construtor (`TS2554`):**
  - `src/users/application/use-cases/get-users.use-case.spec.ts:19` (`new GetUsersUseCase(userRepository, logger)`)
  - `src/roles/application/use-cases/get-roles.use-case.spec.ts:19` (`new GetRolesUseCase(roleRepository, logger)`)
  - `src/roles/application/use-cases/update-role.use-case.spec.ts:22` (`new UpdateRoleUseCase(roleRepository, logger)`)
  - `src/permissions/application/use-cases/get-permissions.use-case.spec.ts:19` (`new GetPermissionsUseCase(permissionRepository, logger)`)
- **[Alta] `test/utils/db-helper.ts` incompatível com Prisma 7 e órfão:** instancia `new PrismaClient()` (L11) sem o adapter `PrismaPg`, usa `console.*` (L19,22,47), engole exceções em `truncateAll()` (L46-48) e não é usado em nenhum teste E2E.
- **[Alta] Falso positivo em `test/users.e2e-spec.ts:141`:** `expect(deletedUser?.deletedAt).toBeDefined()` passa mesmo quando `deletedAt` é `null` (deveria ser `expect(deletedUser?.deletedAt).toBeInstanceOf(Date)`).
- **[Média] Divergência de middleware em `test/utils/e2e-helper.ts:47-60`:** não registra `cookieParser()`, divergindo de `src/main.ts:55` e impedindo testes E2E reais de fluxo via cookies `HttpOnly`.
- **[Média] Flakiness e isolamento nos testes E2E:**
  - `test/auth.e2e-spec.ts:88` usa `setTimeout(100)` arbitrário para aguardar listener assíncrono; `afterAll` não limpa registros residuais em caso de falha intermediária; faltam testes de cookie-only refresh/logout, auditoria `FAILED` e token expirado.
  - `test/auth-cleanup.e2e-spec.ts:99,102` lê `process.env.CLEANUP_API_KEY!` diretamente e faz assert exato `{ deletedCount: 2 }` frágil em banco compartilhado.
  - `test/roles.e2e-spec.ts` e `test/permissions.e2e-spec.ts` não têm `afterEach`, não testam RBAC (`403`) e validam `200` no `DELETE`.
  - `test/health.e2e-spec.ts` envia JWT para `/health/integrations` (que é `@Public()`) e não testa `503` nem `/cleancache`.
- **[Média] Cobertura faltante e mascaramento:**
  - Falta teste unitário dedicado para `src/auth/application/helpers/issue-auth-tokens.helper.ts`, `role.entity.ts`, `permission.entity.ts` e validação Zod em `role.dto.spec.ts`/`permission.dto.spec.ts`.
  - Uso generalizado de `/* istanbul ignore next */` em classes/construtores de `src/core/` e `src/health/` mascarando cobertura real de branches.
  - Inconsistência entre testes unitários que usam `Test.createTestingModule` vs instanciação direta, excesso de `any` + `eslint-disable` nos mocks, e asserção duplicada em `get-users.use-case.spec.ts:28-29`.

---

## 10. Documentação, Regras (`.agents/`) e CI/CD

<!-- ai:section id="project-overview.technical-debt.docs-ci" category="documentation" tags="docs,adr,c4,flow,guides,ci" -->

- **[Alta] CI quebrado para Prisma 7:** `.github/workflows/_quality.yml:28` faz hash de `prisma/schema.prisma`, arquivo inexistente (o schema é multi-file em `prisma/schema/`).
- **[Alta] Diagramas C4 contradizem a arquitetura real:** `docs/c4/c4-context.md:32` e `docs/c4/c4-containers.md:43,51` documentam a JWT Blacklist no **Redis**, mas ela está implementada em **PostgreSQL** (`PostgresBlacklistRepository` / ADR 0007). Também omitem `HealthModule` e integrações GCP.
- **[Alta] `docs/flow/` incompleto e desatualizado:**
  - Faltam diagramas para `refresh-token.use-case.ts` e `logout.use-case.ts` (violando a skill `mermaid-flow`).
  - `docs/flow/auth/login.use-case.mermaid.md:27-43` ainda descreve o fluxo antigo (sem `UserLoggedInEvent`, sem `jti`, sem `refreshToken`).
  - Nenhum arquivo em `docs/flow/` ou `docs/c4/` fecha com `<!-- ai:doc-end ... -->` (exigido por `documentation-standard`).
- **[Média] ADRs desatualizadas:**
  - `docs/adr/0001-auth-module-architecture.md` continua `status: active` afirmando JWT `1d` (real: `15m`) e ausência de blacklist, sem vínculo com a ADR 0007.
  - `docs/adr/0007-auth-refresh-token-and-blacklist.md` segue `status: draft`, usa prefixo `I*Repository` (real: sem `I`) e omite `AD-002` (`CleanableRepository`).
  - `docs/adr/0004-permissions-module-architecture.md:38` trata `PermissionsGuard`/`PolicyGuard` como futuros (já implementados).
- **[Média] Guias (`docs/guides/pt-br/` e `en/`) com divergências relevantes:**
  - Prefixo `/api` ausente nas URLs de vários guias e no `README.md:36` (`/v1/health` vs `/api/v1/health`).
  - `design-system.md` e `validation-zod.md` documentam campo `"success"` inexistente, `TransformResponseInterceptor` (real: `TransformInterceptor`) e códigos `APP-400`/`APP-404` (reais: `APP-001`..`APP-300`).
  - `pagination.md` coloca metadados na raiz de `meta` (real: `meta.pagination`) e omite `sortBy`/`sortOrder`.
  - `multi-tenancy-prisma.md` documenta `this.prisma.safe` (RLS) que **não existe** no código e usa `console.log` em exemplo (também presente em `gcp-integrations.md:21`).
  - `prisma-database.md` referencia `prisma/schema.prisma` inexistente.
  - `authentication.md`, `health-module.md`, `cache.md`, `testing.md`, `ci-cd-releases.md` e `performance.md` contêm informações defasadas (limites 150MB vs 8GB, Redis 7 vs 8, `make start` vs `make sys-up`, meta 90% vs 87% branches, Brotli inexistente, workflows `main.yml`/`_release.yml` inexistentes).
- **[Baixa] Links quebrados e governança `.agents/` & `.specs/`:**
  - `.agents/AGENTS.md:9` aponta para `.agents/rules/commands.md` (o arquivo real é `allowed-commands.md`) e não lista a skill `c4-architecture`.
  - `README.md:62` e `README.pt-BR.md:62` linkam `docs/changelogs/` (diretório inexistente).
  - `.specs/features/auth-refresh-blacklist/` está concluída em `STATE.md`, mas `spec.md` tem checkboxes desmarcados e `tasks.md` segue `Status: Draft`; `STATE.md` mistura `IBlacklistRepository` (`AD-001`) com `BlacklistRepository` (`AD-002`).

---

## 11. Roadmap Sugerido de Remediação

<!-- ai:section id="project-overview.technical-debt.roadmap" category="planning" tags="roadmap,priorities,action-plan" -->

### Onda 1 — Segurança e Bugs Críticos (P0)
- [x] Adicionar proteção `@Roles('ADMIN')` / `@Permissions(...)` em `RolesController` e `PermissionsController` + testes E2E `403`.
- [x] Remover `{ dto }` do log em `UpdateUserUseCase` (eliminar vazamento de senha/PII).
- [x] Remover ou proteger `GET /api/v1/health/cleancache` (trocar para `POST`/`DELETE` protegido).
- [x] Alinhar `ZodValidationPipe` + `GlobalExceptionFilter` (`details` + `ErrorCode.VALIDATION_ERROR`) e sanitizar mensagens de erro 500.
- [x] Corrigir `issueAuthTokens` para suportar paths aninhados (`setByPath`) + criar `issue-auth-tokens.helper.spec.ts`.
- [x] Tornar `RefreshTokenUseCase` atômico (`$transaction` + update condicional) e `PostgresBlacklistRepository.revoke` idempotente (`upsert`).
- [x] Ajustar `RefreshTokenSchema` para aceitar body `undefined` (fluxos cookie-only) + adicionar `cookieParser()` em `e2e-helper.ts`.
- [x] Corrigir `Entity.equals` (`entity.id.equals(this._id)`), `PolicyGuard` (checar `requiredPermissions.length > 0`) e `UpdateUserUseCase` (`avatarUrl !== undefined`).

### Onda 2 — Padronização de Controllers, Logs e Observabilidade (P1)
- [x] Adotar `PaginationQueryDto` + `orderBy` em `RolesController` e `PermissionsController`, e implementar `sortBy`/`sortOrder` (com whitelist) em `Users`, `Roles` e `Permissions`.
- [x] Validar `:id` (UUID) via Zod em todos os endpoints `:id` e padronizar `204 No Content` nos `@Delete`.
- [x] Configurar `.addBearerAuth()` / `.addCookieAuth()` em `src/main.ts` e completar Swagger em `AuthController`, `RolesController`, `PermissionsController` e `UsersController`.
- [x] Remover `@Cache()` e adicionar `@SkipThrottle()` em `HealthController`; proteger `/health/integrations`; ajustar limites de memória via `ConfigService`.
- [x] Desacoplar `PinoLogger` de `DomainError`, corrigir assinatura `logger.error({ code }, msg)` e adicionar logs antes de `throw` em `UpdateRoleUseCase`, `AuthController` e Health Indicators.
- [x] Restaurar log `stdout` em produção no `logger.config.ts`, adicionar redact em `req.headers['x-api-key']`, trocar `SimpleSpanProcessor` por `BatchSpanProcessor` em `tracing.ts` e adicionar flag `OTEL_ENABLED`.

### Onda 3 — Arquitetura DDD, Banco de Dados e Testes (P2)
- [x] Resolver acoplamento `core/auth` ↔ `auth/` e eliminar `JwtModule` / `PostgresBlacklistRepository` duplicados em `AuthFeatureModule`.
- [x] Desacoplar `application/` de `interface/dto/` (usar interfaces `*Input` / entidades nos UseCases e mapear para `*ResponseDto` nos controllers) e injetar abstração `PasswordHasher`.
- [x] Padronizar `src/auth/infrastructure/persistence/postgres/` → `prisma/` e mover health indicators para `src/health/infrastructure/`.
- [x] Corrigir bugs de banco/domínio: colisão de e-mail em soft-delete, revogação de tokens no `DeleteUserUseCase`, proteção de integridade no delete de `Role`/`Permission`, validação de `permissionIds`, índices Prisma (adicionar `expiresAt`/`deletedAt` e remover redundantes). _Índices redundantes removidos em #96._
- [x] Corrigir os 4 `.spec.ts` com argumento extra (`TS2554`), o falso positivo `toBeDefined()` em `users.e2e-spec.ts`, atualizar/remover `db-helper.ts` e remover `pubsub-listener.example.ts` de `src/`. _O exemplo foi para `docs/examples/` (#64)._
- [x] Corrigir sintaxe de `.env.example`, declarar `@opentelemetry/sdk-trace-base` e `dotenv` (ou remover `dotenv`) em `package.json`, e ajustar `CustomThrottlerGuard` para ler cookies. _`dotenv` declarado e os span processors vêm do `tracing` do `sdk-node` (#80)._

### Onda 4 — Refino, Nomenclatura e Sincronização Documental (P3)
- [x] Migrar imports relativos (`../../`, `../../../`) para aliases `@/...` e eliminar `any` nos mappers Prisma. _Feito em #71 e #70; o ESLint proíbe `../`._
- [x] Padronizar nomenclaturas (`UserLoggedInEvent` → `LoginAttemptedEvent`, idioma EN consistente, `Create*Schema`, remover abreviações de 1 letra, `IPrismaService`).
- [x] Corrigir `.github/workflows/_quality.yml:28`, links quebrados em `AGENTS.md`/`README.md`, C4 (Postgres Blacklist), ADRs `0001`/`0007`, diagramas faltantes em `docs/flow/auth/` e guias divergentes. _Feito em #37 a #39, #84, #85 e #99._

---

## 12. Matriz Completa de Erros e Dependências Técnicas

<!-- ai:section id="project-overview.technical-debt.matrix" category="architecture" tags="matrix,table,issues,prioritized" -->

Tabela consolidada com todos os **108** achados identificados nesta auditoria, ordenados estritamente de **Crítica** à **Baixa** (achados registrados depois da auditoria entram no fim, com número novo).

| number | Severidade | Concern | Location (file:line) | Impact | Mitigation | resolved |
| :---: | :--- | :--- | :--- | :--- | :--- | :---: |
| 1 | Crítica | `RolesController` e `PermissionsController` sem proteção RBAC (`@Roles`/`@Permissions`) | `src/roles/interface/controllers/roles.controller.ts:20-60`; `src/permissions/interface/controllers/permissions.controller.ts:23-66` | Qualquer usuário autenticado pode criar, alterar ou excluir papéis e permissões do sistema (escalação de privilégio / destruição de RBAC) | Aplicar `@Roles('ADMIN')` e/ou `@Permissions(...)` granulares em ambos os controllers e adicionar testes E2E validando `403 Forbidden` | [x] |
| 2 | Crítica | Vazamento de senha em texto puro e PII nos logs em `UpdateUserUseCase` | `src/users/application/use-cases/update-user.use-case.ts:22` | `this.logger.info({ dto })` expõe `dto.password`, `dto.email` e `dto.name` nos logs, violando `logging.md` (item 3) | Logar apenas metadados seguros (`{ userId: id, updatedFields: Object.keys(dto) }`), nunca o payload `dto` completo | [x] |
| 3 | Crítica | Endpoint `GET /api/v1/health/cleancache` público mutando estado via `GET` | `src/health/interface/controllers/health.controller.ts:89-94` | Qualquer ator não autenticado pode invalidar cache continuamente (DoS/degradação) e viola REST (`GET` com efeito colateral) | Remover o endpoint ou convertê-lo para `POST`/`DELETE /api/v1/health/clean-cache` protegido por `@Roles('ADMIN')` ou `@ApiKey(...)` | [x] |
| 4 | Crítica | Contrato quebrado entre `ZodValidationPipe` (`errors`) e `GlobalExceptionFilter` (`details`) | `src/core/pipes/zod-validation.pipe.ts:33-36`; `src/core/filters/global-exception.filter.ts:46-51` | Erros de validação por campo são descartados (`error.details` sempre sai `null`) e `error.code` sai `"Validation failed"` em vez de `APP-002` | Alterar `ZodValidationPipe` para lançar `{ error: ErrorCode.VALIDATION_ERROR, message: 'Validation failed', details: z.flattenError(error).fieldErrors }` | [x] |
| 5 | Crítica | `issueAuthTokens` grava claim paths aninhados como chave plana no JWT | `src/auth/application/helpers/issue-auth-tokens.helper.ts:31-34,49-55` | `JwtStrategy` lê claims via `getByPath` (`split('.')`), fazendo paths como `realm_access.roles` retornarem `[]` e quebrando RBAC/Permissions | Implementar helper `setByPath(payload, path, value)` (com proteção contra prototype pollution) e cobrir com testes unitários | [x] |
| 6 | Crítica | Race condition (TOCTOU) e rotação não-atômica em `RefreshTokenUseCase` | `src/auth/application/use-cases/refresh-token.use-case.ts:38-89`; `src/auth/infrastructure/persistence/postgres/postgres-refresh-token.repository.ts:55-60` | Requisições concorrentes com o mesmo refresh token burlam detecção de reuso e emitem múltiplos pares válidos; falhas após `revoke` deixam usuário sem token | Executar rotação em `$transaction` com `updateMany({ where: { id, isRevoked: false }, data: { isRevoked: true } })` validando `count === 1` | [x] |
| 7 | Crítica | `RefreshTokenSchema` rejeita `POST /auth/refresh` e `POST /auth/logout` sem body (cookie-only) | `src/auth/interface/dto/refresh-token.dto.ts:4-11`; `src/auth/interface/controllers/auth.controller.ts:93-99,118-125` | Requisições com cookies `HttpOnly` sem corpo JSON chegam com `req.body = undefined` e falham com `400 Bad Request` antes de ler o cookie | Ajustar schema para `z.object({ refreshToken: z.string().min(1).optional() }).optional().default({})` e validar o token resolvido | [x] |
| 8 | Crítica | `Entity.equals()` compara `UniqueEntityId` por referência de objeto (`===`) | `src/core/entities/entity.ts:21` | Duas instâncias da mesma entidade com o mesmo UUID retornam `false` em `entity.equals(other)` | Substituir `entity.id === this._id` por `entity.id.equals(this._id)` | [x] |
| 9 | Crítica | `GlobalExceptionFilter` expõe `exception.message` interna em erros HTTP 500 | `src/core/filters/global-exception.filter.ts:60-62` | Vazamento de mensagens internas de Prisma, SQL ou bibliotecas diretamente na resposta HTTP ao cliente | Retornar mensagem genérica `'An unexpected error occurred'` para erros 500 em produção e mapear códigos Prisma conhecidos (`P2002`, `P2025`) | [x] |
| 10 | Alta | `DocumentBuilder` (Swagger) sem `.addBearerAuth()` e `.addCookieAuth()` | `src/main.ts:58-72` | Botão `Authorize` do Swagger UI não funciona para JWT/cookies apesar de `persistAuthorization: true` | Adicionar `.addBearerAuth()` e `.addCookieAuth('accessToken')` na configuração do `DocumentBuilder` | [x] |
| 11 | Alta | Ausência total de documentação Swagger em `AuthController`, `RolesController`, `PermissionsController` e DTOs de Auth | `src/auth/interface/controllers/auth.controller.ts:21-136`; `src/roles/interface/controllers/roles.controller.ts:20-60`; `src/permissions/interface/controllers/permissions.controller.ts:23-66`; `src/auth/interface/dto/{login,refresh-token}.dto.ts` | Endpoints aparecem sem tag, sem descrição, sem schemas de entrada/saída e sem requisito de autenticação em `/docs` | Adicionar `@ApiTags`, `@ApiBearerAuth`, `@ApiOperation`, `@ApiResponse` e `@ApiProperty` em todos os controllers e DTOs | [x] |
| 12 | Alta | `RolesController` e `PermissionsController` não utilizam `PaginationQueryDto` | `src/roles/interface/controllers/roles.controller.ts:38-44`; `src/permissions/interface/controllers/permissions.controller.ts:41-47` | Permite `limit=1000000` (DoS/OOM), `page <= 0` (erro Prisma 500) e `limit=0` (`Infinity`/`NaN`), violando `api-standards.md` e `validation.md` | Substituir `ParseIntPipe` por `@Query() query: PaginationQueryDto` validado via Zod | [x] |
| 13 | Alta | Endpoints `:id` sem validação Zod de UUID em `Users`, `Roles` e `Permissions` | `src/users/interface/controllers/users.controller.ts:61,69,78`; `src/roles/interface/controllers/roles.controller.ts:47,52,57`; `src/permissions/interface/controllers/permissions.controller.ts:50,56,63` | IDs inválidos chegam ao banco de dados desnecessariamente, violando `validation.md` (validação de Params) | Criar `UuidParamDto` com `@UseZodSchema(z.object({ id: z.string().uuid() }))` e aplicar em todos os handlers `:id` | [x] |
| 14 | Alta | `HealthController` aplica `@Cache()` em health checks e omite `@SkipThrottle()` | `src/health/interface/controllers/health.controller.ts:43-87` | Probes de liveness/readiness podem receber `429 Too Many Requests` ou `200 OK` cacheado por 60s durante indisponibilidade real | Remover `@Cache()` dos endpoints de saúde e adicionar `@SkipThrottle()` no `HealthController` | [x] |
| 15 | Alta | Contradição `@Public()` + `@ApiBearerAuth()` e exposição pública de `/health/integrations` | `src/health/interface/controllers/health.controller.ts:66-70` | Expõe detalhes internos de banco/Redis/GCP e mensagens de erro sem autenticação, enquanto o Swagger afirma exigir Bearer Auth | Remover `@Public()` (proteger com `@Roles('ADMIN')` ou `@ApiKey(...)`) e alinhar os decorators Swagger | [x] |
| 16 | Alta | `DomainError` chama `logger.error(message, { code })` com assinatura invertida do Pino | `src/core/errors/domain.error.ts:10` | Em todos os UseCases que passam `this.logger` para `DomainError`, o objeto `{ code }` é descartado da saída JSON estruturada do Pino | Corrigir a ordem para `logger.error({ code, ...context }, message)` ou centralizar o log estruturado fora da entidade de erro | [x] |
| 17 | Alta | `DomainError` acopla `PinoLogger` (`nestjs-pino`) na classe base de erro de domínio | `src/core/errors/domain.error.ts:1,8-10` | Viola isolamento de domínio (DDD / `architecture.md`), acoplando infraestrutura de log em toda classe de erro de negócio | Remover `PinoLogger` do construtor de `DomainError`, manter erro puro de domínio e logar antes do `throw` (ou no `GlobalExceptionFilter`) | [x] |
| 18 | Alta | Violação da regra "log antes de `throw`" em `UpdateRoleUseCase`, `AuthController` e Health Indicators | `src/roles/application/use-cases/update-role.use-case.ts:9-25`; `src/auth/interface/controllers/auth.controller.ts:103`; `src/health/application/indicators/{bigquery,prisma,pubsub,redis,storage}.health.ts` | Falhas lançam exceções sem registro prévio em nível `error` (e `redis.health.ts:31` engole a exceção original), perdendo rastreabilidade | Injetar `PinoLogger`, registrar `this.logger.error({ err, ... }, ...)` antes de cada `throw` e preservar a causa original no `RedisHealthIndicator` | [x] |
| 19 | Alta | `logger.config.ts` remove `stdout` em produção, deixando só `pino-opentelemetry-transport` | `src/core/config/logger.config.ts:52-87` | Se o coletor OTLP falhar ou em ambientes que coletam logs de `stdout` (Cloud Run/K8s/Docker), a aplicação fica 100% cega | Manter destino JSON estruturado em `stdout` (`pino/file` fd 1) em produção junto com o transporte OTLP opcional | [x] |
| 20 | Alta | OpenTelemetry usa `SimpleSpanProcessor` em vez de `BatchSpanProcessor` | `src/tracing.ts:73` | Exporta cada span individualmente/sincronamente, causando overhead alto de rede, CPU e latência em produção | Substituir `SimpleSpanProcessor` por `BatchSpanProcessor` em `src/tracing.ts` | [x] |
| 21 | Alta | Estrutura `src/auth/infrastructure/persistence/postgres/` diverge do padrão `prisma/` | `src/auth/infrastructure/persistence/postgres/postgres-*.repository.ts` | Viola `.agents/rules/folder-structure.md` (`infrastructure/persistence/prisma/prisma-*.repository.ts`), apesar de usar `PrismaService` | Renomear diretório/arquivos para `infrastructure/persistence/prisma/prisma-*.repository.ts` (ou atualizar `folder-structure.md` se `postgres/` for oficial) | [x] |
| 22 | Alta | Módulo `health` sem camada `infrastructure/` (indicators acoplados em `application/`) | `src/health/application/indicators/*.health.ts`; `src/health/application/services/health-integrations.service.ts` | Viola `folder-structure.md` e `architecture.md`, misturando adaptadores Prisma/Redis/GCP na camada `application` | Mover implementações concretas dos indicadores para `src/health/infrastructure/indicators/` e depender de abstrações na `application` | [x] |
| 23 | Alta | Camada `application/` acoplada à camada `interface/dto/` em 16 UseCases | `src/{users,roles,permissions}/application/use-cases/*.ts`; `src/auth/application/use-cases/login.use-case.ts:8` | Viola inversão de dependência (DDD/DIP): UseCases dependem de DTOs HTTP/Swagger e retornam `*ResponseDto` diretamente | Definir interfaces `*Input` / `*Output` (ou entidades) na `application/` e fazer o mapeamento para `*ResponseDto` nos controllers | [x] |
| 24 | Alta | Dependência invertida `core/auth` → `auth/infrastructure` e providers duplicados | `src/core/auth/auth.module.ts:12-13`; `src/core/auth/strategies/jwt.strategy.ts:14-17`; `src/auth/auth.module.ts:26-33,41,51-58` | A camada `core` importa infraestrutura de um feature module; `AuthFeatureModule` duplica `JwtModule` e instancia um 2º `PostgresBlacklistRepository` | Mover a porta `BlacklistRepository` (interface + token) para `core/auth`, injetar a implementação via módulo de infra/feature e reutilizar `JwtModule` único | [x] |
| 25 | Alta | Acoplamento de `application/` a bibliotecas concretas (`argon2`, `@Cron`, `@OnEvent`) | `src/auth/application/use-cases/login.use-case.ts:6`; `src/users/application/use-cases/{create,update}-user.use-case.ts`; `src/auth/application/services/auth-cleanup.service.ts:2`; `src/auth/application/listeners/login-audit.listener.ts:2` | Viola DIP (`architecture.md`), dificultando troca de algoritmo de hash ou reuso fora de NestJS Schedule/EventEmitter | Criar interface `PasswordHasher` com implementação `Argon2PasswordHasher` em `infrastructure/` e mover triggers `@Cron`/`@OnEvent` para adaptadores de infra/interface | [x] |
| 26 | Alta | Contratos de repositório assimétricos entre `Users`, `Roles`, `Permissions` e `Auth` | `src/users/domain/user.repository.ts:10`; `src/roles/domain/role.repository.ts:6,12-17`; `src/permissions/domain/permission.repository.ts:12`; `src/auth/domain/repositories/refresh-token.repository.ts:6-12` | Retornos incompatíveis (`{ users }` vs `{ roles }` vs `{ permissions }`), `permissionIds` fora da entidade `Role` e parâmetros posicionais em `RefreshTokenRepository` | Padronizar retornos paginados como `{ items: T[]; total: number }`, modelar `permissionIds` no domínio e usar objetos/entidades na assinatura de `create` | [x] |
| 27 | Alta | Colisão de e-mail com usuário soft-deleted gera HTTP 500 (`P2002`) | `prisma/schema/auth.prisma:12`; `src/users/infrastructure/persistence/prisma/prisma-user.repository.ts:51`; `src/users/application/use-cases/{create,update}-user.use-case.ts` | `findWithRolesAndPermissions` filtra `deletedAt: null`, mas `User.email` é `@unique` global; recriar e-mail deletado explode com `P2002` não tratado | Criar índice único parcial no Postgres (`WHERE "deletedAt" IS NULL`) ou consultar incluindo soft-deleted e tratar `P2002` como `ConflictError` | [x] |
| 28 | Alta | Soft-delete de usuário não revoga `RefreshToken`s ativos | `src/users/application/use-cases/delete-user.use-case.ts:18-25`; `src/users/infrastructure/persistence/prisma/prisma-user.repository.ts:83-91` | Usuário deletado mantém refresh tokens ativos no banco e sessões válidas até expirarem | Revogar todos os refresh tokens/sessões do usuário (e blacklistear sessões ativas) ao executar `DeleteUserUseCase` | [x] |
| 29 | Alta | Hard-delete de `Role` e `Permission` sem proteção de integridade ou papéis críticos | `src/roles/application/use-cases/delete-role.use-case.ts:16-22`; `src/permissions/application/use-cases/delete-permission.use-case.ts:16-22` | Permite excluir `ADMIN` ou papéis atribuídos a usuários, desconectando permissões em cascata e podendo travar o acesso ao sistema | Bloquear exclusão de papéis protegidos de sistema (`ADMIN`) e validar vínculos ativos antes de deletar (ou adotar soft-delete) | [x] |
| 30 | Alta | `permissionIds` inexistentes em `Role` explodem com Prisma `P2025` (HTTP 500) | `src/roles/infrastructure/persistence/prisma/prisma-role.repository.ts:25-27,80-82` | `connect`/`set` com IDs inexistentes lança exceção interna Prisma `P2025` em vez de erro de negócio (`400`/`404`) | Validar existência de todos os `permissionIds` no UseCase antes de persistir e mapear `P2025` para `EntityNotFoundError` | [x] |
| 31 | Alta | `PostgresBlacklistRepository.revoke` não-idempotente (`P2002`) e `isRevoked` usa `findFirst` | `src/auth/infrastructure/persistence/postgres/postgres-blacklist.repository.ts:15,22` | Logouts simultâneos ou retries com mesmo `jti` geram HTTP 500 (`P2002` em coluna `@unique`) | Trocar `create` por `upsert` (idempotente) em `revoke()` e usar `findUnique` em `isRevoked()` | [x] |
| 32 | Alta | Non-null assertion `user.password!` e timing side-channel no `LoginUseCase` | `src/auth/application/use-cases/login.use-case.ts:71-81` | Se `user.password` estiver vazio/nulo, `argon2.verify` gera HTTP 500; retorno imediato quando `!user` permite enumeração de e-mails por latência | Validar presença do hash e executar verificação contra hash dummy em caso de usuário inexistente para equalizar tempo de resposta | [x] |
| 33 | Alta | Erro de sintaxe em `.env.example` na variável `CLEANUP_API_KEY` | `.env.example:69` | `CLEANUP_API_KEY = 'test-cleanup-api-key-123456';` contém espaços, aspas e `;`, quebrando o valor carregado por novos devs | Corrigir para `CLEANUP_API_KEY=test-cleanup-api-key-123456` | [x] |
| 34 | Alta | 4 testes unitários passam argumento extra ao construtor (`TS2554`) | `src/users/application/use-cases/get-users.use-case.spec.ts:19`; `src/roles/application/use-cases/{get-roles,update-role}.use-case.spec.ts:19,22`; `src/permissions/application/use-cases/get-permissions.use-case.spec.ts:19` | Erro de tipagem `TS2554` sob compilação estrita e evidencia omissão do `PinoLogger` em `UpdateRoleUseCase` | Injetar `PinoLogger` em `UpdateRoleUseCase` e alinhar os argumentos de construtor nos 4 `.spec.ts` | [x] |
| 35 | Alta | `test/utils/db-helper.ts` incompatível com Prisma 7, usa `console.*`, engole erros e é órfão | `test/utils/db-helper.ts:11,19,22,46-48` | `new PrismaClient()` sem driver adapter `PrismaPg` quebra no Prisma 7; viola `logging.md` (uso de `console.*`) e silencia falhas em `truncateAll()` | Remover o arquivo órfão ou atualizá-lo para usar `PrismaPg`, relançar erros e eliminar `console.*` | [x] |
| 36 | Alta | Falso positivo na asserção de soft-delete em `test/users.e2e-spec.ts` | `test/users.e2e-spec.ts:141` | `expect(deletedUser?.deletedAt).toBeDefined()` retorna `true` mesmo quando `deletedAt === null`, mascarando regressões | Alterar para `expect(deletedUser?.deletedAt).toBeInstanceOf(Date)` | [x] |
| 37 | Alta | Workflow CI `_quality.yml` faz hash de `prisma/schema.prisma` inexistente | `.github/workflows/_quality.yml:28` | Cache key do Prisma no CI fica inválida/inconsistente porque o schema multi-file está em `prisma/schema/` | Atualizar `hashFiles('prisma/schema.prisma')` para `hashFiles('prisma/schema/**/*.prisma')` | [x] |
| 38 | Alta | Diagramas C4 contradizem a arquitetura real (Blacklist no Redis vs PostgreSQL) | `docs/c4/c4-context.md:32`; `docs/c4/c4-containers.md:43,51` | Documentação arquitetural enganosa para o time e agentes IA; omite ainda `HealthModule` e serviços GCP | Atualizar ambos os C4 apontando a JWT Blacklist para PostgreSQL (`PostgresBlacklistRepository`) e incluir `HealthModule` e GCP | [x] |
| 39 | Alta | `docs/flow/auth/` incompleto e `login.use-case.mermaid.md` desatualizado | `docs/flow/auth/login.use-case.mermaid.md:27-43`; `src/auth/application/use-cases/{refresh-token,logout}.use-case.ts` | Viola a skill `mermaid-flow`; faltam diagramas de `refresh-token` e `logout` e o de `login` omite auditoria, `jti` e `refreshToken` | Criar `refresh-token.use-case.mermaid.md` e `logout.use-case.mermaid.md`, e atualizar `login.use-case.mermaid.md` | [x] |
| 40 | Média | Swagger `/docs` exposto em produção sem flag/guard de ambiente | `src/main.ts:67-72` | Expõe mapa completo de rotas e contratos da API publicamente em produção | Condicionar `SwaggerModule.setup(...)` a `configService.get('NODE_ENV') !== 'production'` ou flag `SWAGGER_ENABLED` | [x] |
| 41 | Média | `MetaDto` e `ErrorDetailDto` divergem do envelope retornado em runtime | `src/core/dto/api-response.dto.ts:3-35` | Swagger omite `statusCode`, `correlationId` e `cached` realmente enviados por `TransformInterceptor` e `GlobalExceptionFilter` | Adicionar os campos `statusCode`, `correlationId` e `cached` em `MetaDto` e `statusCode` em `ErrorDetailDto` | [x] |
| 42 | Média | `UsersController` com documentação Swagger incompleta | `src/users/interface/controllers/users.controller.ts:26-81` | Faltam `@ApiBearerAuth()`, `@ApiParam({ name: 'id', format: 'uuid' })`, respostas `400/401/403/404/409` e tipagem do item no `PaginatedResponseDto` | Completar annotations Swagger em todos os endpoints do `UsersController` | [x] |
| 43 | Média | `RolesController` e `PermissionsController` retornam HTTP `200` no `@Delete` | `src/roles/interface/controllers/roles.controller.ts:56-59`; `src/permissions/interface/controllers/permissions.controller.ts:62-65` | Inconsistente com `UsersController` (`204 No Content`), devolvendo `200 OK` com `data: undefined` | Adicionar `@HttpCode(HttpStatus.NO_CONTENT)` em ambos os métodos `remove()` e atualizar os E2Es | [x] |
| 44 | Média | `PrismaRoleRepository.findAll` e `PrismaPermissionRepository.findAll` sem `orderBy` | `src/roles/infrastructure/persistence/prisma/prisma-role.repository.ts:56-60`; `src/permissions/infrastructure/persistence/prisma/prisma-permission.repository.ts:40` | Paginação não-determinística no PostgreSQL (itens podem duplicar ou sumir entre páginas) | Adicionar ordenação determinística padrão (ex.: `orderBy: { createdAt: 'desc' }`) com suporte a `sortBy`/`sortOrder` | [x] |
| 45 | Média | `GetUsersUseCase` / `PrismaUserRepository.findAll` ignoram `sortBy` e `sortOrder` | `src/users/application/use-cases/get-users.use-case.ts:17-28`; `src/users/infrastructure/persistence/prisma/prisma-user.repository.ts:34` | Contrato enganoso: parâmetros documentados no Swagger/DTO são aceitos e silenciosamente ignorados | Implementar ordenação dinâmica com whitelist explícita de colunas permitidas (ex.: `createdAt`, `name`, `email`) | [x] |
| 46 | Média | Divergência entre schemas Zod e DTOs (`avatarUrl`/`status` e campos `.nullable()`) | `src/users/interface/dto/user.dto.ts:6-22,45`; `src/roles/interface/dto/role.dto.ts:9,21,33`; `src/permissions/interface/dto/permission.dto.ts:8,19,28` | `CreateUserSchema` aceita campos ignorados pelo UseCase; DTOs omitem `\| null` e `nullable: true` no Swagger | Alinhar exatamente os campos dos schemas Zod com os DTOs TypeScript, `@ApiProperty({ nullable: true })` e UseCases | [x] |
| 47 | Média | `CacheInterceptor` executa invalidação e escrita como *fire-and-forget* | `src/core/cache/interceptors/cache.interceptor.ts:64,91` | Race condition: leitura logo após `POST`/`PATCH`/`DELETE` pode retornar dados stale antes da invalidação concluir no Redis | Utilizar `mergeMap`/`switchMap` com `from(...)` (ou aguardar `incrementNamespaceVersion`) no pipeline RxJS | [x] |
| 48 | Média | `CacheInterceptor` sem ordenação de query keys, sem check HTTP e sem escopo por usuário | `src/core/cache/interceptors/cache.interceptor.ts:38-88` | Cache miss para `?a=1&b=2` vs `?b=2&a=1`, risco de erro em contextos não-HTTP e vazamento cross-user em rotas autenticadas | Normalizar/ordenar chaves de `req.query`, checar `context.getType() !== 'http'` e suportar opção `scope: 'user' \| 'global'` | [x] |
| 49 | Média | Namespace de cache implícito em `UsersController` e ausência de cache em `Roles`/`Permissions` | `src/users/interface/controllers/users.controller.ts:42,50,58,66,74`; `src/roles/interface/controllers/roles.controller.ts:33-59`; `src/permissions/interface/controllers/permissions.controller.ts:36-65` | Mutações em outros módulos não invalidam cache de `UsersController`; `Roles`/`Permissions` (alta leitura) não aproveitam cache | Definir namespaces explícitos (`'users'`, `'roles'`, `'permissions'`) e aplicar `@Cache`/`@InvalidateCache` em `Roles` e `Permissions` | [x] |
| 50 | Média | `CustomThrottlerGuard` ignora cookie `accessToken`, não checa blacklist e usa token mágico | `src/core/auth/guards/custom-throttler.guard.ts:39,80-92` | Usuários via cookie caem no limite `global` (10 req/min por IP) em vez de `authenticated` (500 req/min); acoplamento à string `'THROTTLER:MODULE_OPTIONS'` | Extrair JWT também de `req.cookies?.accessToken`, evitar setar `req.user` em rotas públicas/revogadas e usar `getOptionsToken()` | [x] |
| 51 | Média | `PolicyGuard` sofre bypass de `@Roles` se `@Permissions()` for vazio (`[]`) | `src/core/auth/guards/policy.guard.ts:62-65` | `[].every(...)` avalia para `true`, concedendo acesso indevido mesmo sem a role exigida | Verificar `requiredPermissions && requiredPermissions.length > 0 && requiredPermissions.every(...)` | [x] |
| 52 | Média | `AuthController` lê `process.env` direto, cookie `refreshToken` sem `path` e duplicação | `src/auth/interface/controllers/auth.controller.ts:35,56-59,82-87,98-100,108-113,124-126` | Bypassa `ConfigService`; envia `refreshToken` em todas as requisições da API; lógica duplicada de leitura de cookie; refresh no body reduz ganho do `HttpOnly` | Injetar `ConfigService`, definir `path: '/api/v1/auth'` no cookie `refreshToken`, extrair helper para cookie e documentar/configurar envio no body _Fechado: `ConfigService`, cookie `refreshToken` com `path: '/api/v1/auth'`, `extractAccessToken` e a flag `AUTH_REFRESH_TOKEN_IN_BODY` (padrão `false`). Desligada, login e refresh devolvem só `{ accessToken }` e refresh/logout ignoram `refreshToken` no body (só o cookie `HttpOnly`); ligada (clientes sem cookie), o token também vai e vem pelo body. Documentado no Swagger e em `docs/guides/{en,pt-br}/authentication.md`._ | [x] |
| 53 | Média | `TransformInterceptor` lê `statusCode` antes de `next.handle()`, envolve `204` e usa property injection | `src/core/interceptors/transform.interceptor.ts:28,51-83` | Pode capturar status desatualizado, devolver body `{ meta, data: undefined }` em rotas `204` e foge do padrão constructor injection | Migrar `Reflector` para o construtor, ler `response?.statusCode` dentro do `map()` e ignorar envelope quando status for `204` | [x] |
| 54 | Média | Limites de memória hardcoded em 8 GB no `HealthController` | `src/health/interface/controllers/health.controller.ts:61-62` | Containers sofrem OOM muito antes de 8 GB, tornando os checks `memory_heap` e `memory_rss` ineficazes | Parametrizar limites via `ConfigService` (`HEALTH_MEMORY_HEAP_MB`, `HEALTH_MEMORY_RSS_MB`) com defaults realistas (ex.: 300–512 MB) | [x] |
| 55 | Média | `LogoutUseCase` sem log estruturado de auditoria/observabilidade | `src/auth/application/use-cases/logout.use-case.ts:18-46` | Falta visibilidade operacional de eventos de revogação de sessão nos logs estruturados | Injetar `PinoLogger` e registrar `this.logger.info({ jti, hasRefreshToken }, 'User logged out')` sem expor tokens brutos | [x] |
| 56 | Média | Serviços de infraestrutura usam `new Logger()` do NestJS em vez de `PinoLogger` | `src/core/filters/global-exception.filter.ts:28`; `src/core/cache/cache.service.ts:8`; `src/core/infrastructure/lifecycle.service.ts:6`; `src/core/infrastructure/persistence/prisma/prisma.service.ts:11`; `src/core/infrastructure/gcp/{bigquery,pubsub,storage}.service.ts:6` | Viola `logging.md` (item 1) e impede campos estruturados ricos (JSON key-value) nos logs desses serviços | Injetar `@InjectPinoLogger(...)` / `PinoLogger` (ou padronizar a exceção para serviços instanciados via factory). _Feito: `PrismaService` e os serviços GCP recebem o `PinoLogger` pela factory; o bootstrap (`main.ts`) já usa o `Logger` do `nestjs-pino`._ | [x] |
| 57 | Média | `src/main.ts` usa assinatura incorreta em `logger.error` e não encerra em `uncaughtException` | `src/main.ts:22-28` | Metadados `{ promise, reason }` / `{ err, origin }` não são estruturados pelo wrapper NestJS `Logger`, e processo continua em estado corrompido após `uncaughtException` | Logar com formato compatível (ou `PinoLogger`) e encerrar o processo com graceful shutdown + `process.exit(1)` em `uncaughtException` | [x] |
| 58 | Média | Ausência de flag `OTEL_ENABLED` (exportação OTLP ativa em dev/test sem coletor) | `src/tracing.ts:55`; `src/core/config/logger.config.ts:82` | Tentativas contínuas de exportação HTTP para `localhost:4318` gerando ruído, handles abertos em E2E e overhead local | Adicionar `OTEL_ENABLED` (boolean, default `false` em dev/test) no `env.schema.ts` e condicionar `otelSDK` e `pino-opentelemetry-transport`. _Feito: sem valor, liga só com `NODE_ENV=production`; `src/load-env.ts` carrega o `.env` antes do `tracing.ts`, e o stdout segue sem OTel._ | [x] |
| 59 | Média | `logger.config.ts` não redacta `req.headers['x-api-key']` | `src/core/config/logger.config.ts:39-44` | Chaves de API estáticas (`CLEANUP_API_KEY`) podem vazar nos logs HTTP | Adicionar `'req.headers["x-api-key"]'` em `redact.paths` | [x] |
| 60 | Média | Duplicação de `AsyncLocalStorage` (`RequestContext` vs `TraceContext`), `requestId` morto e `req` sem `_` | `src/core/infrastructure/context/request-context.ts:1-31`; `src/core/infrastructure/context/context.middleware.ts:7`; `src/core/utils/trace-context.ts:1-26` | Dois stores ALS e dois middlewares para o mesmo ciclo de requisição, import `'async_hooks'` inconsistente com `'node:async_hooks'` e parâmetro `req` sem `_` | Unificar `RequestContext` e `TraceContext` em um único `AsyncLocalStorage` + middleware com `user` e `correlationId`, usando `'node:async_hooks'` _Na Onda C, o `correlationId` passou a seguir uma regra só (header, senão trace id ativo, senão UUID), compartilhada com o `genReqId` do pino-http: o mesmo valor no header, no envelope, nos logs e no access log, inclusive com OTel desligado._ | [x] |
| 61 | Média | Layout de `domain/` divergente entre `auth/` (subpastas) e `users`/`roles`/`permissions` (flat) | `src/auth/domain/`; `src/{users,roles,permissions}/domain/` | Inconsistência estrutural entre módulos dificultando previsibilidade para devs e geradores | Oficializar um padrão único em `.agents/rules/folder-structure.md` (recomendado: subpastas `entities/`, `repositories/`, `events/`) e alinhar os módulos | [x] |
| 62 | Média | Acoplamento direto entre módulos de domínio (`auth` → `users`, `roles` → `permissions`) | `src/auth/application/use-cases/{login,refresh-token}.use-case.ts`; `src/roles/domain/role.entity.ts:1`; `src/users/domain/user.entity.ts:7-18` | Inconsistência entre importar entidade de outro módulo vs duplicar interfaces (`UserRole`/`UserPermission`), aumentando acoplamento entre bounded contexts | Definir fachadas/portas públicas exportadas por módulo ou contratos explícitos de leitura entre domínios _Fechado: Auth lê usuários pela porta `USER_AUTH_READER` (`src/users/application/ports`), com `findForLogin` (único que carrega o hash) e `findForRefresh` (sem hash); Roles lê permissões por `PERMISSION_READER`. `UsersModule` e `PermissionsModule` exportam só as portas, e o `RolesModule` não exporta o repositório. `User` usa as entidades `Role` e `Permission` no lugar de `UserRole`/`UserPermission` (`Users -> Roles -> Permissions`). O `eslint.config.mjs` bloqueia `roles`/`permissions` importando `users`/`auth` e o acesso direto ao repositório do outro módulo; regras em `.agents/rules/folder-structure.md` e ADR 0001; fechos em #105 a #107._ | [x] |
| 63 | Média | Entidades de domínio anêmicas ignorando classes base `Entity<Props>` e `ValueObject` | `src/users/domain/user.entity.ts:20-40`; `src/roles/domain/role.entity.ts:3-14`; `src/permissions/domain/permission.entity.ts:1-11` | `src/core/entities/*` fica praticamente sem adoção e entidades aceitam mutação arbitrária sem invariantes via `Object.assign` | Adotar `Entity<Props>`/`UniqueEntityId` (após corrigir item #8) ou remover abstrações não utilizadas e encapsular métodos de domínio _Fechado: `User`, `Role` e `Permission` estendem `Entity<Props>` com `UniqueEntityId` (`create(props, id?)`, getters só de leitura, cópia só dos campos conhecidos) e `User` guarda o e-mail no value object `Email` (formato `algo@algo` sem espaço, mais frouxo que o `z.email()` dos DTOs, então nada que a API aceita é rejeitado). Repositórios recebem dados simples no `update` e os DTOs de resposta convertem o id com `toString()`: o contrato HTTP não mudou (ids UUID em string, sem hash, sem `props`/`_id`, provado no e2e)._ | [x] |
| 64 | Média | Código morto em `auth/` e arquivo de exemplo quebrado em produção (`PubSubListenerExample`) | `src/auth/domain/entities/login-audit.entity.ts:1-47`; `src/auth/domain/entities/refresh-token.entity.ts:52-54`; `src/health/application/listeners/pubsub-listener.example.ts:12,36,51,56`; `src/health/health.module.ts:13,25` | `LoginAudit` e `RefreshToken.revoke()` nunca são usados em produção; `PubSubListenerExample` fica em `src/` com promise descartada em `try/catch`, `ack()` em erro e log de PII | Usar `LoginAudit` no repositório ou removê-la; mover `pubsub-listener.example.ts` para `docs/examples/` (corrigindo `await`/`nack()`/PII) e limpar imports comentados | [x] |
| 65 | Média | DI inconsistente em `health/` (property + constructor injection, 10 deps, GCP sempre instanciado) e `PrismaModule` redundante | `src/health/application/services/health-integrations.service.ts:16-49`; `src/health/health.module.ts:28-57`; `src/roles/roles.module.ts:13`; `src/permissions/permissions.module.ts:13` | Dificulta testes, viola OCP/DI e instancia clientes GCP com `'primary-project-id'` mesmo quando desabilitados | Uniformizar todos os indicators com constructor injection (`isHealthy(key)`), condicionar providers GCP às flags `*_ENABLED` e remover `PrismaModule` de `RolesModule`/`PermissionsModule` | [x] |
| 66 | Média | Evento `UserLoggedInEvent` com nome enganoso para falhas de login | `src/auth/domain/events/user-logged-in.event.ts:1-27`; `src/auth/application/use-cases/login.use-case.ts:40-56,72,79,84` | Dispara `'auth.user.logged_in'` inclusive quando o usuário não existe (`status: 'FAILED'`), induzindo futuros subscribers ao erro | Renomear para `LoginAttemptedEvent` (`'auth.login.attempted'`) ou separar em `UserLoggedInEvent` e `UserLoginFailedEvent` | [x] |
| 67 | Média | Idiomas misturados PT-BR (DTOs Auth) e EN (UseCases/Controllers/Core) | `src/auth/interface/dto/login.dto.ts:5-6`; `src/auth/interface/dto/refresh-token.dto.ts:5` | API devolve mensagens de validação `400` em português e erros `401`/`403` em inglês | Padronizar todas as mensagens de erro e validação da API em um único idioma (inglês, seguindo o restante do projeto) | [x] |
| 68 | Média | `UserSession` exportado como `class` dentro de `interfaces/user-session.interface.ts` | `src/core/auth/interfaces/user-session.interface.ts:1` | Violação semântica de pasta/arquivo (`*.interface.ts` contendo `class` com `!`) | Converter para `export interface UserSession` (ou mover para `dto/`/`types/` se precisar de runtime metadata) | [x] |
| 69 | Média | Prefixo húngaro `IPrismaService` fora do padrão do projeto | `src/core/infrastructure/persistence/prisma/prisma-service.interface.ts:1` | Inconsistente com todas as demais interfaces do repositório (`UserRepository`, `BlacklistRepository`, etc.) | Renomear para `PrismaServiceContract` ou `DatabaseClient` (sem prefixo `I`) | [x] |
| 70 | Média | Uso generalizado de imports relativos (`../`, `../../`, `../../../`) violando `naming-conventions.md` | `src/app.module.ts:8-25`; `src/tracing.ts:17`; `src/core/**/*.ts`; `src/{users,roles,permissions,health}/**/*.ts` | Descumpre `.agents/rules/naming-conventions.md` (item 4) e dificulta refatorações de diretórios | Migrar imports cross-folder para aliases absolutos `@/...` e configurar regra ESLint (`no-restricted-imports`) para impedir regressões | [x] |
| 71 | Média | Uso de `any` + `eslint-disable` nos mappers Prisma em produção | `src/users/infrastructure/persistence/prisma/prisma-user.repository.ts:93-94`; `src/roles/infrastructure/persistence/prisma/prisma-role.repository.ts:11-18` | Perde type-safety entre schema Prisma e entidades de domínio em alterações de banco | Tipar `mapToDomain` com `Prisma.UserGetPayload<...>` e `Prisma.RoleGetPayload<{ include: { permissions: true } }>` e remover `eslint-disable` | [x] |
| 72 | Média | Bug ao limpar `avatarUrl` para `null` em `UpdateUserUseCase` | `src/users/application/use-cases/update-user.use-case.ts:48` | `dto.avatarUrl ?? user.avatarUrl` trata `null` como fallback, tornando impossível remover o avatar de um usuário | Alterar para `dto.avatarUrl !== undefined ? dto.avatarUrl : user.avatarUrl` | [x] |
| 73 | Média | `LogoutUseCase` não verifica ownership do `refreshToken` | `src/auth/application/use-cases/logout.use-case.ts:37-45`; `src/auth/interface/controllers/auth.controller.ts:128-132` | Sem validar `storedToken.userId === input.userId`, um usuário autenticado poderia revogar token de outro usuário se o obtivesse | Passar `userId` (`user.sub`) no `LogoutInput` e rejeitar/ignorar quando `storedToken.userId !== input.userId` | [x] |
| 74 | Média | `LoginUseCase` e `RefreshTokenUseCase` checam `user.status !== ACTIVE` em vez de `user.isActive` | `src/auth/application/use-cases/login.use-case.ts:83`; `src/auth/application/use-cases/refresh-token.use-case.ts:73` | Ignora a checagem de `!this.deletedAt` encapsulada em `User.isActive`, ficando dependente do filtro do repositório Prisma | Substituir `user.status !== UserStatus.ACTIVE` por `!user.isActive` em ambos os UseCases | [x] |
| 75 | Média | Mass assignment / poluição de objeto em `Role`/`Permission` e `where` sem `deletedAt: null` em `PrismaUserRepository` | `src/roles/application/use-cases/{create,update}-role.use-case.ts:23,27`; `src/permissions/application/use-cases/update-permission.use-case.ts:36`; `src/users/infrastructure/persistence/prisma/prisma-user.repository.ts:15,71,85` | `new Role(dto)` copia `permissionIds` para a instância; `update`/`delete` de usuário sem `deletedAt: null` no `where` permite race condition | Mapear explicitamente os campos permitidos ao instanciar/atualizar entidades e incluir `deletedAt: null` nas operações de `PrismaUserRepository` | [x] |
| 76 | Média | Over-fetching (3 JOINs para checar e-mail + hash `password` em `findAll`/`findById`) e índices faltantes | `src/users/application/use-cases/{create,update}-user.use-case.ts:22,31`; `src/users/infrastructure/persistence/prisma/prisma-user.repository.ts:30-43`; `prisma/schema/auth.prisma:9-24,50-64` | Consultas desnecessariamente pesadas, tráfego de hashes Argon2 em listagens e full table scans em `cleanupExpired` e listagem de usuários | Criar `existsByEmail`/`findByEmail` leve, usar `select` omitindo `password` em `findAll`/`findById`, e adicionar `@@index([expiresAt])` em `RefreshToken` e `@@index([deletedAt, createdAt])` em `User` | [x] |
| 77 | Média | `AuthCleanupService` sem distributed lock e sem isolamento de erro entre repositórios | `src/auth/application/services/auth-cleanup.service.ts:19-45` | Em múltiplas réplicas o cron roda em paralelo causando contenção; erro no 1º repositório aborta a limpeza dos demais | Adicionar lock distribuído (Redis `SET NX EX` ou Postgres advisory lock) e envolver cada repositório em `try/catch` isolado (`Promise.allSettled`) | [x] |
| 78 | Média | `env.schema.ts` exige variáveis desnecessárias, repete `.preprocess`, usa APIs Zod v4 deprecated e omite `NODE_ENV`/TTLs | `src/core/config/env.schema.ts:23-85`; `src/core/pipes/zod-validation.pipe.ts:13,35` | Obriga `GCP_PRIMARY_PROJECT_ID` e `POSTGRES_*` mesmo sem uso; violação DRY; deprecations `format()`/`flatten()`/`ZodSchema` no Zod 4 | Tornar variáveis GCP/Postgres condicionais, extrair helper `booleanFromEnv`, atualizar para `z.ZodType`/`z.flattenError`/`z.prettifyError` e validar `NODE_ENV` + TTLs de auth _Fechado: `NODE_ENV` validado, `POSTGRES_*` opcionais, `GCP_PRIMARY_PROJECT_ID` exigido só com flag GCP ligada, helper `booleanFromEnv`, sem APIs Zod 4 deprecated e TTLs de auth validados (`AUTH_ACCESS_TOKEN_TTL`, `AUTH_REFRESH_TOKEN_TTL`, ver #90)._ | [x] |
| 79 | Média | `src/main.ts` lê `process.env.PORT` diretamente em vez de `ConfigService` | `src/main.ts:74` | Ignora o valor coagido/validado pelo `envSchema` (`PORT` como número) | Usar `configService.get<number>('PORT') ?? 3000` | [x] |
| 80 | Média | Dependências fantasmas não declaradas em `package.json` (`@opentelemetry/sdk-trace-base`, `dotenv`) | `src/tracing.ts:8`; `prisma/seed.ts:4`; `package.json:27-107` | Dependem de resolução transitiva no `node_modules` e podem quebrar em updates ou gerenciadores estritos (`pnpm`) | Declarar `@opentelemetry/sdk-trace-base` em `dependencies` e `dotenv` em `devDependencies` (ou usar `node --env-file` nativo do Node 24) | [x] |
| 81 | Média | `test/utils/e2e-helper.ts` não registra `cookieParser()` | `test/utils/e2e-helper.ts:47-60` | Diverge de `src/main.ts:55` e impede testes E2E reais de autenticação, refresh e logout via cookies `HttpOnly` | Registrar `app.use(cookieParser())` no `e2e-helper.ts` | [x] |
| 82 | Média | Flakiness, vazamento de estado e lacunas nos testes E2E | `test/auth.e2e-spec.ts:19-21,88,219-221`; `test/auth-cleanup.e2e-spec.ts:99,102`; `test/{roles,permissions,users,health}.e2e-spec.ts` | `setTimeout(100)` flaky em CI, dados residuais em falhas, asserts frágeis em banco compartilhado e ausência de cenários `400/401/403/404/409/503` e cookies | Substituir sleep por polling determinístico, limpar estado em `afterEach`/`afterAll`, usar `ConfigService` e cobrir cenários negativos e fluxos de cookie _Fechado: sem `setTimeout` (polling), limpeza em `afterAll`/`afterEach`, asserts com ids e totais exatos, cenários `400/401/403/404/409` e de cookie, e `503` em `GET /health/integrations` com o banco fora (falha só o `$queryRaw` da instância de teste, sem derrubar o Postgres)._ | [x] |
| 83 | Média | Lacunas de cobertura unitária (`issue-auth-tokens.helper.ts`, `role/permission.entity.ts`, schemas Zod em `role/permission.dto.spec.ts`) | `src/auth/application/helpers/issue-auth-tokens.helper.ts`; `src/{roles,permissions}/domain/*.entity.ts`; `src/{roles,permissions}/interface/dto/*.dto.spec.ts` | Bugs como o de claim paths aninhados (item #5) passaram despercebidos por falta de testes diretos | Criar `issue-auth-tokens.helper.spec.ts`, `role.entity.spec.ts`, `permission.entity.spec.ts` e validar os schemas Zod em `role.dto.spec.ts` e `permission.dto.spec.ts` | [x] |
| 84 | Média | ADRs `0001`, `0004` e `0007` desatualizadas frente à implementação real | `docs/adr/0001-auth-module-architecture.md:6,31-44`; `docs/adr/0004-permissions-module-architecture.md:38`; `docs/adr/0007-auth-refresh-token-and-blacklist.md:6,45,56` | Contradições sobre TTL (`1d` vs `15m`), existência de blacklist/guards, status `draft` em feature concluída e prefixos `I*Repository` | Atualizar status (`0007` → `active`, `0001` → linkando `0007`), corrigir nomes dos repositórios e registrar `AD-002` (`CleanableRepository`) | [x] |
| 85 | Média | Guias (`docs/guides/pt-br/` e `en/`) e `README.md` com divergências relevantes do código | `docs/guides/pt-br/*.md`; `docs/guides/en/*.md`; `README.md:36`; `README.pt-BR.md:36` | Documentam rotas sem `/api`, campo `"success"` inexistente, códigos `APP-400`, `this.prisma.safe` inexistente, `prisma/schema.prisma`, `console.log` e workflows CI antigos | Revisar e sincronizar os guias (PT-BR e EN) e o `README` com o código real, removendo ou marcando como planejadas features não implementadas | [x] |
| 86 | Baixa | `EntityNotFoundError` com prefixo `Entity` inconsistente nas subclasses de `DomainError` | `src/core/errors/domain.error.ts:17` | Única subclasse com prefixo `Entity` (contrastando com `ConflictError`, `UnauthorizedError`, `ForbiddenError`, `BusinessRuleError`) | Renomear para `NotFoundError` (ou manter alias temporário) e avaliar assinatura semântica `(resource, identifier)` | [x] |
| 87 | Baixa | `serializers: { serialized: maskValue }` é código morto em `logger.config.ts` | `src/core/config/logger.config.ts:5-6,34-36` | `serialized` não é chave padrão do `pino-http`, gerando falsa sensação de mascaramento | Remover `maskValue`/`serialized` morto ou aplicá-lo nos serializers reais (`req`/`res`/`err`) se necessário | [x] |
| 88 | Baixa | `issueAuthTokens` implementado como helper procedural em vez de serviço injetável | `src/auth/application/helpers/issue-auth-tokens.helper.ts:23-28` | Obriga passar `jwtService`, `configService` e `refreshTokenRepository` manualmente, inflando construtores de `LoginUseCase` e `RefreshTokenUseCase` | Converter em `@Injectable() TokenIssuerService` registrado no `AuthFeatureModule` | [x] |
| 89 | Baixa | Nomes genéricos/enganosos de métodos (`handle*`) e rota fora de `kebab-case` (`cleancache`) no `HealthController` | `src/health/interface/controllers/health.controller.ts:59,85,90,92` | `handleCache()` limpa cache e `cleancache` foge do padrão `kebab-case` | Renomear métodos para `checkHealth()`, `checkIntegrations()`, `invalidateCache()` e rota para `clean-cache` (se mantida) | [x] |
| 90 | Baixa | Constante de fallback TTL duplicada com nomes trocados e TTLs hardcoded (`15m`/`7d`) | `src/auth/application/helpers/issue-auth-tokens.helper.ts:8-9`; `src/auth/application/use-cases/logout.use-case.ts:10`; `src/auth/auth.module.ts:30` | `ACCESS_TOKEN_TTL_FALLBACK_MS` vs `ACCESS_TOKEN_FALLBACK_TTL_MS` duplicados e TTLs não configuráveis via ambiente | Centralizar constantes/configuração de `JWT_EXPIRATION` e `REFRESH_TOKEN_EXPIRATION` no `env.schema.ts` e `ConfigService` _Fechado: `AUTH_ACCESS_TOKEN_TTL` (padrão `15m`) e `AUTH_REFRESH_TOKEN_TTL` (padrão `7d`) validados no `env.schema.ts` e no `.env.example` e entregues pelo provider `AUTH_TOKEN_TTL` (`src/auth/domain/auth-token-ttl.ts`, lido do `ConfigService` no `AuthModule`). Deles derivam o `exp` do JWT, a expiração da sessão e do refresh token (e, por ela, os cookies) e o TTL das entradas da blacklist (jti e `sid:`)._ | [x] |
| 91 | Baixa | Colisão conceitual entre `AuthFeatureModule` (`src/auth/auth.module.ts`) e `AuthModule` (`src/core/auth/auth.module.ts`) | `src/auth/auth.module.ts:62`; `src/core/auth/auth.module.ts:56` | Dois arquivos `auth.module.ts` com responsabilidades distintas gerando confusão em imports | Renomear `src/core/auth/` para `src/core/security/` (`SecurityModule`) ou manter nomes explícitos consistentes com o arquivo | [x] |
| 92 | Baixa | Convenção divergente de schemas Zod (`CreateUserSchema` vs `createRoleSchema`) e parâmetro de construtor (`partial` vs `props`) | `src/users/interface/dto/user.dto.ts:6,14,19`; `src/roles/interface/dto/role.dto.ts:7,13`; `src/permissions/interface/dto/permission.dto.ts:6,11`; `src/{users,roles,permissions}/domain/*.entity.ts` | Inconsistência estilística entre módulos CRUD equivalentes | Padronizar schemas Zod (ex.: `PascalCase` ou `camelCase`) e parâmetro de construtor (`props`) em todos os módulos | [x] |
| 93 | Baixa | `LoginAudit.status` como `string` genérico e indicadores `*.health.ts` sem sufixo `-indicator` | `src/auth/domain/entities/login-audit.entity.ts:8`; `src/auth/domain/repositories/login-audit.repository.ts:6`; `src/health/application/indicators/*.health.ts` | Enfraquece tipagem de `LoginAuditStatus` (e duplica union em `login.use-case.ts:41`); nome do arquivo diverge da classe `*HealthIndicator` | Usar o tipo `LoginAuditStatus` em `LoginAudit`/`LoginAuditRepository`/`LoginUseCase` e padronizar `*.health-indicator.ts` | [x] |
| 94 | Baixa | Abreviações crípticas de 1–3 letras (`u`, `p`, `pid`, `i`, `r`, `o`, `vo`, `obj`, `prop`, `data`) | `src/users/infrastructure/persistence/prisma/prisma-user.repository.ts:37`; `src/roles/infrastructure/persistence/prisma/prisma-role.repository.ts:14,81`; `src/roles/application/use-cases/get-roles.use-case.ts:19`; `src/permissions/application/use-cases/get-permissions.use-case.ts:22`; `src/auth/application/helpers/issue-auth-tokens.helper.ts:36-41`; `src/tracing.ts:25-35`; `src/main.ts:38`; `src/core/entities/value-object.ts:8`; `src/core/utils/get-by-path.helper.ts:5,14` | Prejudica legibilidade (ex.: `i` representando entidade `Role`/`Permission` e `data` colidindo com chave `{ data: }` do Prisma) | Substituir por nomes descritivos (`user`, `role`, `permission`, `permissionId`, `processor`, `origin`, `valueObject`, `record`) | [x] |
| 95 | Baixa | Inconsistência de `import type` (`isolatedModules`) e falta de return types explícitos em controllers | `src/auth/domain/repositories/*.ts`; `src/auth/infrastructure/persistence/postgres/*.ts`; `src/auth/interface/controllers/*.ts`; `src/health/application/indicators/*.ts`; `src/users/domain/user.repository.ts:1` | Pode gerar avisos/erros de bundling com `isolatedModules: true` e dificulta inferência de contratos nos controllers | Ativar `@typescript-eslint/consistent-type-imports` e declarar tipos de retorno explícitos nos handlers dos controllers | [x] |
| 96 | Baixa | Índices redundantes no Prisma, `@@map` inconsistente (`User`/`Role`/`Permission`) e `LoginAudit.status` como `String` | `prisma/schema/auth.prisma:9-48,60,72,83` | Overhead de escrita/armazenamento nos índices redundantes (`token`, `jti`), mistura PascalCase/snake_case no Postgres e falta de constraint de enum em `LoginAudit.status` | Remover `@@index([token])` e `@@index([jti])`, criar `enum LoginAuditStatus` e planejar migração de `@@map` (`users`, `roles`, `permissions`) _Fechado: migrations antigas apagadas e trocadas por um único `init` (tudo no schema `auth`, com FKs entre módulos, então não há corte limpo por módulo). Ficam fora os índices redundantes (`@@index([token])`/`@@index([jti])` com unique), `login_audits.status` vira o enum `auth."LoginAuditStatus"` (substitui o `CHECK`) e `User`/`Role`/`Permission` viram `users`/`roles`/`permissions`. O `@@index([jti])` de `RefreshToken` fica (não é único). Bancos existentes precisam ser recriados (`docs/guides/{en,pt-br}/prisma-database.md`); `migrate resolve --applied` sozinho não aplica os renomes nem o enum._ | [x] |
| 97 | Baixa | Configurações de build/qualidade defasadas (`tsconfig`, `eslint`, `package.json`) | `tsconfig.json:2-34`; `eslint.config.mjs:20`; `package.json:18,99,142-143,159-165` | Sem `"strict": true`; `lint-staged` roda no repo inteiro; `npm run lint` muta arquivos (`--fix`); `coveragePathIgnorePatterns` cita arquivos inexistentes; `standard-version` deprecated | Habilitar `"strict": true`, ajustar `lint-staged` para rodar nos arquivos staged, separar `lint` vs `lint:fix`, limpar `coveragePathIgnorePatterns` e migrar `standard-version` para `release-please` ou `changesets` _Fechado: `strict: true`, `lint` sem `--fix` (+ `lint:fix`), `lint-staged` só nos arquivos staged, `coveragePathIgnorePatterns` limpo e `standard-version` trocado por `release-please` (`.github/workflows/release-please.yml` na `main`, action pinada por SHA, `release-please-config.json` e `.release-please-manifest.json` em `0.0.1`). Configuração do repositório: habilitar "Allow GitHub Actions to create and approve pull requests" (Settings > Actions > General)._ | [x] |
| 98 | Baixa | Abuso de `/* istanbul ignore next */`, `any` em mocks e asserção duplicada nos `.spec.ts` | `src/core/**/*.ts`; `src/health/**/*.ts`; `src/users/application/use-cases/get-users.use-case.spec.ts:28-29`; `src/auth/infrastructure/persistence/postgres/postgres-blacklist.repository.spec.ts:25-30` | Mascara cobertura real de branches e reduz confiabilidade dos testes unitários | Remover `/* istanbul ignore next */` desnecessários, adotar `jest.Mocked<T>`, remover asserção duplicada e testes fora de escopo _Fechado: sem `/* istanbul ignore next */`, sem teste fora de escopo nem asserção duplicada e sem `any` nos specs: mocks com `jest.Mocked<T>` (repositórios e use cases) ou tipos estreitos (`createPrismaMock`, `RedisMock`, `unknown`)._ | [x] |
| 99 | Baixa | Links quebrados e inconsistências de governança em `.agents/`, `README.md`, `docs/` e `.specs/` | `.agents/AGENTS.md:9,27-33`; `README.md:62`; `README.pt-BR.md:62`; `docs/flow/**/*.md`; `docs/c4/*.md`; `.specs/features/auth-refresh-blacklist/{spec,tasks}.md`; `.specs/STATE.md:6` | Links quebrados (`commands.md`, `docs/changelogs/`), skill `c4-architecture` fora do índice, falta de `<!-- ai:doc-end -->` e artefatos de feature concluída ainda em `Draft` | Corrigir link para `allowed-commands.md`, listar `c4-architecture`, remover/criar `docs/changelogs/`, adicionar `<!-- ai:doc-end -->` e fechar status de `auth-refresh-blacklist` | [x] |
| 100 | Média | Suítes E2E dependem de `--runInBand` por compartilharem o banco `nest_test` | `package.json` (`test:e2e`); `test/*.e2e-spec.ts`; `test/.env.e2e` | Todas as suítes limpam e populam o mesmo banco; rodar em paralelo gera interferência entre suítes e falhas intermitentes, e a suíte fica serial e lenta | Isolar o banco por worker (schema ou database por `JEST_WORKER_ID`) ou usar transação com rollback por teste, e então remover o `--runInBand` | [x] |
| 101 | Baixa | Margem de cobertura de branches perto do limite de 87% | `package.json` (`jest.coverageThreshold.global.branches: 87`) | A cobertura de branches fica logo acima do limite; qualquer mudança com poucos testes de branch quebra o `test:cov` no CI | Subir a cobertura de branches com testes nos caminhos de erro, ou revisar o limite e os `/* istanbul ignore next */` (#98) _Fechado: branches em 89,34% (limite 87%) com testes de comportamento (claims de role/permission não-array no JWT, claims malformadas no logout, `rotatedAt`), sem `/* istanbul ignore next */` nem exclusão nova._ | [x] |
| 102 | Baixa | `RolesGuard` e `PermissionsGuard` opt-in ainda sem uso | `src/auth/interface/guards/roles.guard.ts`; `src/auth/interface/guards/permissions.guard.ts`; `src/auth/interface/guards/policy.guard.ts:23` | Os guards existem e têm testes, mas nenhuma rota os usa (o `PolicyGuard` global cobre `@Roles`/`@Permissions`); código mantido sem consumidor | Documentar um caso de uso real com `@UseGuards()` ou remover os dois guards | [x] |
| 103 | Média | Refresh concorrente (duas abas) dispara a detecção de reuso e desloga o usuário | `src/auth/application/use-cases/refresh-token.use-case.ts:67-94` | A aba que perde a corrida lê o token já rotacionado e revoga a família inteira, deslogando sem ataque | Janela de reuso (`AUTH_REFRESH_REUSE_INTERVAL_SECONDS`, padrão 20 s) contada de `rotatedAt`: dentro dela o token rotacionado ganha um par novo na mesma sessão (checado de forma atômica, com a sessão ainda ativa); fora dela, ou sem `rotatedAt` (revogado por logout), revoga a família como antes. A tolerância é consumida no mesmo passo atômico (`rotatedAt` volta a `null`): o token antigo rende só um par extra, e a terceira apresentação revoga a família. _Registrado e resolvido na Onda C._ | [x] |
| 104 | Alta | Logout, revoke-session e logout-all não derrubam access tokens de refreshes anteriores da sessão | `src/auth/infrastructure/strategies/jwt.strategy.ts:33-45`; `src/auth/application/use-cases/{logout,revoke-session,logout-all}.use-case.ts` | Só o `currentJti` da sessão ia para a blacklist, e ele muda a cada refresh: access tokens antigos continuavam valendo até expirar (15 min) | Entrada de blacklist por sessão (`sid:<sessionId>`, TTL do access token) em logout, revoke-session, logout-all (e exclusão de usuário, que usa logout-all), evicção LRU e reuse-detection; `JwtStrategy.validate` (e o verifier do throttler) checam `jti` ou `sid` numa só consulta. _Registrado e resolvido na Onda C._ | [x] |
| 105 | Baixa | ESLint não bloqueia Auth e Roles importando a infraestrutura de Users e Permissions | `eslint.config.mjs` (blocos `src/auth/**` e `src/roles/**`) | Só o repositório de domínio do outro módulo estava bloqueado: Auth podia importar `@/users/infrastructure/*` ou `@/permissions/infrastructure/*` (ex.: `PrismaUserRepository`) e Roles, `@/permissions/infrastructure/*`, contornando as portas (#62) | Grupos `@/users/infrastructure/*` e `@/permissions/infrastructure/*` no `no-restricted-imports` de Auth e `@/permissions/infrastructure/*` no de Roles (que já bloqueia `@/users/*`), repetindo os padrões existentes porque o flat config substitui as opções da regra. _Registrado e resolvido após #62._ | [x] |
| 106 | Baixa | `PERMISSION_READER` entrega o repositório inteiro a Roles | `src/permissions/permissions.module.ts:19` | `useExisting: PERMISSION_REPOSITORY` fazia Roles receber a instância com `create`, `update` e `delete`; a porta limitava só o tipo, não o objeto injetado | `PermissionReaderService` (`src/permissions/application/ports/permission-reader.service.ts`) expõe só `findByIds`, como o `UserAuthReaderService` de Users. _Registrado e resolvido após #62._ | [x] |
| 107 | Média | Login rejeita e-mails guardados fora do formato `z.email()` | `src/auth/interface/dto/login.dto.ts:6` | O VO `Email` aceita e-mails mais soltos (e `Email.restore` carrega qualquer linha), mas o `LoginSchema` usava `z.email()`: esses usuários recebiam `400` e não conseguiam logar | `email` do login vira string não vazia com `trim`; e-mail inexistente ou malformado cai no mesmo `401 Incorrect email or password`, sem revelar o motivo. E2E em `test/auth.e2e-spec.ts`. _Registrado e resolvido após #62._ | [x] |
| 108 | Alta | Cache stampede no `@Cache()` e Redis lento pendurando requisições | `src/core/cache/interceptors/cache.interceptor.ts`; `src/core/cache/cache.service.ts` | No miss, o interceptor chamava o handler direto: cache vazio (TTL expirado ou `@InvalidateCache`) com 30 requisições concorrentes dava 30 consultas ao banco, com 1 ou 2 instâncias. Sem `commandTimeout`, Redis pausado pendurava as requisições por mais de 40 s, e Redis parado levava cerca de 50 s até cair no banco (`maxRetriesPerRequest` 20) | Single-flight em duas camadas: `Map<chave, Promise>` no processo (erro vai para todos, não é cacheado, a próxima tenta de novo) e lock `SET lock:<chave> NX PX 5000` entre instâncias, liberado pelo compare-and-delete em Lua compartilhado com o auth-cleanup (`RELEASE_LOCK_SCRIPT`); quem não pega o lock faz polling da chave a cada 50 ms por até 3 s e, no prazo ou em erro do Redis, vai ao banco (fail-open). Cliente ioredis com `commandTimeout` 200 ms, `maxRetriesPerRequest` 1 e `enableOfflineQueue: false`. Rajada de 30 com 2 instâncias: 1 consulta; Redis parado responde em ~7 ms e pausado em ~620 ms, vindo do banco. E2E em `test/cache-single-flight.e2e-spec.ts`. _Registrado e resolvido após #107._ | [x] |

<!-- ai:doc-end id="project-overview.technical-debt" -->
