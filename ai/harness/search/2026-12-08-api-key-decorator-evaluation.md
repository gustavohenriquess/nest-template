---
id: harness.search.api-key-decorator-evaluation
title: Avaliação Arquitetural - Decorator Composto @ApiKey(envVar) vs @Public + @UseGuards
kind: context
category: search
status: active
owner: product-engineering
audience:
  - developers
  - ai-agents
tags:
  - auth
  - nestjs
  - decorator
  - api-key
  - guard
created_at: 2026-12-08
updated_at: 2026-12-08
related:
  - path: ../../../src/auth/interface/controllers/auth-cleanup.controller.ts
    label: Controller de Cleanup
    relation: references
  - path: ../../../src/auth/interface/guards/cleanup-api-key.guard.ts
    label: Guard de API Key
    relation: references
---

<!-- ai:doc id="harness.search.api-key-decorator-evaluation" category="search" kind="context" status="active" -->
<!-- ai:tags auth nestjs decorator api-key guard -->
<!-- ai:audience developers ai-agents -->

# Avaliação Arquitetural: `@ApiKey(envVar)` vs `@Public() + @UseGuards(...)`

<!-- ai:section id="harness.search.api-key-decorator-evaluation.objective" category="search" tags="objective,decorator" -->

## Objetivo da Busca
Avaliar se substituir `@Public()` + `@UseGuards(CleanupApiKeyGuard)` por um decorator composto `@ApiKey('CLEANUP_API_KEY')` traz ganhos de legibilidade, segurança e reutilização.

<!-- ai:section id="harness.search.api-key-decorator-evaluation.files" category="search" tags="files,inspected" -->

## Arquivos Analisados
- `src/auth/interface/controllers/auth-cleanup.controller.ts`
- `src/core/auth/decorators/roles.decorator.ts`
- `src/auth/interface/guards/policy.guard.ts`

<!-- ai:section id="harness.search.api-key-decorator-evaluation.findings" category="search" tags="findings,applyDecorators" -->

## Descobertas
1. **`applyDecorators` é a abordagem idiomática do NestJS:** Um decorator composto `@ApiKey(envVarName: string)` combinando `Public()`, `SetMetadata(API_KEY_ENV_KEY, envVarName)` e `UseGuards(ApiKeyGuard)` (e opcionalmente `@ApiHeader`) reduz verbosidade no controller e elimina o risco de alguém esquecer o `@UseGuards` ao colocar `@Public()`.
   - **Nota (PR #190):** `@ApiKey()` agora só grava metadados. O `ApiKeyGuard` é global, registrado no `AuthModule` (`AD-006`).
2. **Genérico por variável de ambiente:** Usando `Reflector` no `ApiKeyGuard`, o mesmo guard e decorator passam a servir para qualquer outra rota de máquina/webhook no projeto apenas passando o nome da env var (`@ApiKey('OUTRA_API_KEY')`).
3. **Trade-off:** Para apenas 1 endpoint, a implementação atual já é simples e funcional; para reutilização futura e clareza semântica no controller, `@ApiKey('CLEANUP_API_KEY')` é superior.

<!-- ai:doc-end id="harness.search.api-key-decorator-evaluation" -->

---
**Solicitado por:** gustavo._henrique@hotmail.com
