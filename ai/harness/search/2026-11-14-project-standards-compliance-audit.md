---
id: harness.search.project-standards-compliance-audit
title: Auditoria de Padronização e Conformidade Arquitetural do Projeto
kind: context
category: search
status: active
owner: product-engineering
audience:
  - developers
  - ai-agents
tags:
  - architecture
  - ddd
  - standards
  - audit
  - conventions
  - logging
  - pagination
  - imports
created_at: 2026-11-14
updated_at: 2026-11-14
related:
  - path: ../../../.agents/AGENTS.md
    label: Índice de Regras e Skills do Projeto
    relation: references
---

<!-- ai:doc id="harness.search.project-standards-compliance-audit" category="search" kind="context" status="active" -->
<!-- ai:tags architecture ddd standards audit conventions logging pagination imports -->
<!-- ai:audience developers ai-agents -->

# Auditoria de Padronização e Conformidade Arquitetural do Projeto

<!-- ai:section id="harness.search.project-standards-compliance-audit.objective" category="search" tags="objective,audit,standards" -->

## Objetivo da Busca
Verificar se o projeto possui um padrão arquitetural e de código bem definido e se esse padrão está sendo seguido de maneira uniforme em todos os módulos e arquivos do repositório.

<!-- ai:section id="harness.search.project-standards-compliance-audit.files" category="search" tags="files,modules,rules" -->

## Arquivos Analisados
- Regras do projeto em `.agents/rules/*` (`architecture.md`, `folder-structure.md`, `naming-conventions.md`, `error-handling.md`, `validation.md`, `logging.md`, `testing-standards.md`, `api-standards.md`, `lint.md`)
- Módulo `src/users/` (`domain`, `application`, `interface`, `infrastructure`, `users.module.ts`)
- Módulo `src/roles/` (`domain`, `application`, `interface`, `infrastructure`, `roles.module.ts`)
- Módulo `src/permissions/` (`domain`, `application`, `interface`, `infrastructure`, `permissions.module.ts`)
- Módulo `src/auth/` (`domain`, `application`, `interface`, `infrastructure`, `auth.module.ts`)
- Módulo `src/health/` (`application`, `interface`, `health.module.ts`)
- Módulo `src/core/` (`auth`, `cache`, `config`, `decorators`, `dto`, `entities`, `errors`, `filters`, `infrastructure`, `interceptors`, `pipes`, `utils`)
- Testes E2E e utilitários em `test/` (`test/utils/db-helper.ts`, `test/utils/e2e-helper.ts`)

<!-- ai:section id="harness.search.project-standards-compliance-audit.findings" category="search" tags="findings,inconsistencies,violations" -->

## Descobertas

### 1. O projeto define um padrão claro?
Sim. O projeto estabelece um padrão corporativo muito bem documentado em `.agents/rules/`, fundamentado em:
- **DDD em 4 camadas por módulo** (`domain/`, `application/use-cases/`, `interface/controllers|dto/`, `infrastructure/persistence/`).
- **Inversão de Dependência (SOLID)** usando tokens `Symbol` para repositórios.
- **Validação via Zod** com `@UseZodSchema()` e `ZodValidationPipe` global.
- **Erros de Domínio** (`DomainError`, `EntityNotFoundError`, `ConflictError`, `UnauthorizedError`, `ForbiddenError`) traduzidos pelo `GlobalExceptionFilter`.
- **Logs estruturados com Pino** (`nestjs-pino`), redaction de PII e registro de log antes do disparo de exceções.
- **Imports com alias `@/`**, nomenclatura `kebab-case` para arquivos e testes unitários co-localizados (`.spec.ts`).

### 2. O padrão é seguido em todos os lugares? (Divergências Encontradas)
Não em 100% dos lugares. Embora a estrutura macro seja respeitada, existem divergências importantes entre módulos e desvios pontuais das regras:

1. **Paginação, Validação Zod, Cache, Auth e Swagger nos Controllers (`roles` e `permissions` vs `users`):**
   - `UsersController` usa `PaginationQueryDto` (Zod), `@Roles('ADMIN')`, `@Cache()`, `@InvalidateCache()`, `@HttpCode(HttpStatus.NO_CONTENT)` no `@Delete`, e decoradores do Swagger (`@ApiTags`, `@ApiOperation`, `@ApiResponse`).
   - `RolesController` e `PermissionsController` usam `DefaultValuePipe` + `ParseIntPipe` diretamente na query (`@Query('page', ...)`), não possuem `@Roles()`, `@Cache()`, `@InvalidateCache()`, `@HttpCode(204)` no delete nem anotações do Swagger.

2. **Logs e Observabilidade (`logging.md`):**
   - **Falta de logger ao lançar `DomainError`:** `UpdateRoleUseCase` e `LoginUseCase` lançam `EntityNotFoundError`, `ConflictError`, `UnauthorizedError` e `ForbiddenError` sem injetar/passar o `PinoLogger`.
   - **Logger do Nest vs `PinoLogger`:** Serviços em `core` e `health` (`PrismaService`, `CacheService`, `GlobalExceptionFilter`, `BigQueryService`, `PubSubService`, `PubSubListenerExample`) instanciam `new Logger(...)` do `@nestjs/common` em vez de injetar `PinoLogger` (`nestjs-pino`).
   - **Exposição potencial de PII no log:** `UpdateUserUseCase` faz `this.logger.info({ dto }, ...)` onde `dto` pode conter `password` (embora o Pino tenha `redact` configurado para `*.password`, a regra `logging.md` recomenda evitar logar objetos inteiros com PII).
   - **Uso de `console.log` / `console.error`:** Presente em `test/utils/db-helper.ts`.

3. **Estrutura de Pastas e Modelagem das Entidades (`folder-structure.md` e `architecture.md`):**
   - Em `users`, `roles` e `permissions`, os arquivos ficam direto em `domain/*.entity.ts` e `domain/*.repository.ts`, as entidades são classes anêmicas (`Object.assign(this, partial)`) sem herdar de `Entity<Props>` (`src/core/entities/entity.ts`), e a persistência fica em `infrastructure/persistence/prisma/prisma-*.repository.ts`.
   - Em `auth`, foram criadas subpastas `domain/entities/` e `domain/repositories/` com arquivos barrel (`index.ts`), as entidades (`RefreshToken`, `LoginAudit`) herdam de `Entity<Props>` com `UniqueEntityId`, e a persistência foi colocada em `infrastructure/persistence/postgres/postgres-*.repository.ts`.
   - Os Use Cases da camada `application` importam DTOs (`Create*Dto`, `*ResponseDto`) diretamente da camada `interface/dto/`, acoplando `application` à camada `interface`.

4. **Convenção de Imports e Nomenclatura (`naming-conventions.md`):**
   - Diversos arquivos usam caminhos relativos profundos (`../../` e `../../../`) em vez do alias `@/` (ex.: `prisma-user.repository.ts`, `prisma-role.repository.ts`, `prisma-permission.repository.ts`, `health.controller.ts`, `use-cases/*.ts`, `jwt.strategy.ts`).
   - Schemas Zod têm nomenclatura inconsistente: `PascalCase` em `user.dto.ts`, `login.dto.ts` e `pagination-query.dto.ts` (`CreateUserSchema`, `LoginSchema`, `PaginationQuerySchema`) vs `camelCase` em `role.dto.ts` e `permission.dto.ts` (`createRoleSchema`, `createPermissionSchema`).
   - Nome da classe do módulo em `src/auth/auth.module.ts` é `AuthFeatureModule` (para não colidir com `AuthModule` de `src/core/auth/auth.module.ts`).
     > **Nota (PR #190):** o módulo do core foi removido e esta classe agora se chama `AuthModule`.

<!-- ai:doc-end id="harness.search.project-standards-compliance-audit" -->

---
**Solicitado por:** gustavo._henrique@hotmail.com
