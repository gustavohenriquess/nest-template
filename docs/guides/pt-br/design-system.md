# Design System e Convenções

Neste template backend, o "Design System" se refere à estrita padronização das respostas da API, tratamento de erros e convenções de código. Isso garante que as aplicações frontend que consomem esta API possam confiar em um contrato altamente previsível.

## 1. Tratamento de Erros Padronizado

Todas as exceções não tratadas e erros HTTP são interceptados pelo `GlobalExceptionFilter` (`src/core/filters/global-exception.filter.ts`).

### O Contrato de Resposta de Erro
Em vez de stack traces brutos ou estruturas de erro variáveis, a API **sempre** retorna o seguinte envelope JSON em caso de falha:

```json
{
  "meta": {
    "timestamp": "2026-04-22T12:00:00.000Z",
    "path": "/api/v1/users",
    "statusCode": 400,
    "correlationId": "req-1234-abcd",
    "filters": {}
  },
  "error": {
    "statusCode": 400,
    "code": "APP-002",
    "message": "Validation failed",
    "details": { "email": ["Invalid email address"] }
  }
}
```
**Benefícios:**
- O frontend checa a chave `error` (ou o status HTTP); não existe flag `success`.
- O `correlationId` mapeia diretamente para os seus logs do OpenTelemetry e Pino, tornando o debug uma tarefa fácil.

## 2. Respostas de Sucesso Padronizadas

Da mesma forma, as respostas bem-sucedidas são envelopadas usando o `TransformResponseInterceptor`.

```json
{
  "meta": {
    "timestamp": "2026-04-22T12:00:00.000Z",
    "path": "/api/v1/users/0b4f...",
    "statusCode": 200,
    "correlationId": "req-1234-abcd",
    "filters": {},
    "cached": false
  },
  "data": {
    "id": "0b4f...",
    "name": "John Doe"
  }
}
```

*Nota: Para listas, o `PaginatedResponseDto` torna `data` um array e adiciona `meta.pagination` e `meta.count`.*

## 3. Erros de Domínio

Nós evitamos lançar `new Error()` brutos dentro das nossas camadas de aplicação. Em vez disso, usamos o `DomainError` localizado em `src/core/errors/domain.error.ts`. Isso permite que você anexe códigos de App padronizados de `src/core/errors/error-codes.ts` (ex: `APP-200` para não encontrado) que o filtro global consegue traduzir graciosamente para status codes HTTP.
