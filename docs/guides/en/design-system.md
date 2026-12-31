# Design System & Conventions

In this backend template, the "Design System" refers to the strict standardization of API responses, error handling, and coding conventions. This ensures that frontend applications consuming this API can rely on a highly predictable contract.

## 1. Standardized Error Handling

All unhandled exceptions and HTTP errors are intercepted by the `GlobalExceptionFilter` (`src/core/filters/global-exception.filter.ts`).

### The Error Response Contract
Instead of raw stack traces or varying error structures, the API **always** returns the following JSON envelope upon failure:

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
**Benefits:**
- The frontend checks for the `error` key (or the HTTP status); there is no `success` flag.
- The `correlationId` maps directly to your OpenTelemetry and Pino logs, making debugging a breeze.

## 2. Standardized Success Responses

Similarly, successful responses are enveloped using `TransformResponseInterceptor`.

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

*Note: For lists, `PaginatedResponseDto` makes `data` an array and adds `meta.pagination` and `meta.count`.*

## 3. Domain Errors

We avoid throwing raw `new Error()` inside our application layers. Instead, we use `DomainError` from `src/core/errors/domain.error.ts`. This allows you to attach standardized App Codes from `src/core/errors/error-codes.ts` (e.g., `APP-200` for not found) that the `GlobalExceptionFilter` can translate into HTTP status codes gracefully.
