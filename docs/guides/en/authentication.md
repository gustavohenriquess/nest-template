# Authentication & Authorization (IAM)

## Overview

This guide explains the **Identity & Access Management (IAM)** implementation based on **JWT** used throughout the NestJS template. The security layer follows the **"Secure by Default"** principle – every route is protected unless explicitly marked as public.

## Core Components

| Component | Purpose |
|-----------|---------|
| `JwtStrategy` | Configures the `passport-jwt` strategy, extracts the token from the header and validates the signature. It dynamically extracts **Roles** and **Permissions** using paths defined in environment variables. |
| `JwtAuthGuard` | Global guard (`APP_GUARD`) that delegates authentication to `JwtStrategy`. Rejects requests without a valid token (401). |
| `PolicyGuard` | Global guard (`APP_GUARD`) that implements **Hybrid Authorization (OR logic)**. Grants access if the user has the required Role **OR** the required Permissions. |
| `ApiKeyGuard` | Global guard (`APP_GUARD`) that checks the `x-api-key` header on routes marked with `@ApiKey(envVar)`. Skips every other route. |
| `RolesGuard` | Local guard for manual use. Checks required **roles**. Useful for enforcing strict **AND** logic when used with others. |
| `PermissionsGuard`| Local guard for manual use. Checks granular **permissions/scopes**. Useful for enforcing strict **AND** logic. |
| Decorators | `@Public()` – marks a route as public. `@Roles(...roles)` – declares required roles. `@Permissions(...perms)` – declares required permissions. `@CurrentUser()` – injects the user session. |
| `AuthModule` | Lives in `src/auth`. Registers the strategy and the global guards, so other modules do not import it: they only use the decorators from `src/core/auth/decorators`. |

## Configuration

1. **Environment Variables** – add these to your `.env`:
   ```bash
   JWT_SECRET=my-super-secret-jwt-key-for-local-dev-123
   # Optional: adjust paths based on your Identity Provider (e.g., Microsoft Entra ID, Google)
   AUTH_ROLES_CLAIM_PATH=roles
   AUTH_PERMISSIONS_CLAIM_PATH=permissions
   # Optional: token lifetimes, a positive integer and a unit (s, m, h, d).
   # They drive the JWT exp, the session/refresh-token expiry, the cookies and
   # the blacklist entries; the refresh token must outlive the access token
   AUTH_ACCESS_TOKEN_TTL=15m
   AUTH_REFRESH_TOKEN_TTL=7d
   # Optional: return and accept the refresh token in the body (see below)
   AUTH_REFRESH_TOKEN_IN_BODY=false
   ```
2. **Auth Module** (`src/auth/auth.module.ts`):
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
   The guards are attached globally via `APP_GUARD` so you do not need to add them manually on each controller. They run in this order: `CustomThrottlerGuard` (registered in `src/app.module.ts`), `JwtAuthGuard`, `PolicyGuard`, `ApiKeyGuard`.
3. **Protecting Routes** – by default all routes require authentication.
   ```typescript
   @Get('auth/sessions')
   getSessions() { … }              // Requires a valid JWT

   @ApiKey('HEALTH_API_KEY')
   @Get('health/integrations')
   getIntegrations() { … }          // Requires the x-api-key header

   @Public()
   @Get('health')
   getHealth() { … }                // Public endpoint

   @Roles('ADMIN')
   @Get('admin')
   getAdminData() { … }             // Requires JWT + ADMIN role

   @Permissions('reports:view')
   @Get('reports')
   getReports() { … }               // Requires JWT + 'reports:view' permission

   @Roles('MANAGER')
   @Permissions('billing:write')
   @Patch('billing')
   updateBilling() { … }            // Requires JWT + (MANAGER role OR 'billing:write' permission) - PolicyGuard Default

   // For strict AND logic (Role AND Permission), add the local guards (the global PolicyGuard still runs first):
   @Roles('MANAGER')
   @Permissions('billing:write')
   @UseGuards(RolesGuard, PermissionsGuard)
   @Patch('critical-billing')
   criticalUpdate() { … }           // Requires JWT + MANAGER role AND 'billing:write' permission
   ```

   `RolesGuard` and `PermissionsGuard` are **opt-in**: they only run where you add `@UseGuards()`. Import just the guard class; the module does not need to import `AuthModule`. With a single decorator the global `PolicyGuard` already gives the same result, so use them together when you need role **AND** permission. Users and core cannot import them (the lint rule from ADR 0001, AD-006 blocks `@/auth/*` there), so use them in feature modules outside that chain.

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

   `@ApiKey()` only writes metadata and depends on the global `ApiKeyGuard` registered in `AuthModule`. `test/guard-order.e2e-spec.ts` fails if that registration is removed or reordered; the health and cleanup e2e tests check the 401.

### 4. Accessing the Current User
Use the `@CurrentUser()` decorator to inject the authenticated user session directly into your controller methods.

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

`POST /api/v1/auth/login` does not check the email format: a malformed or unknown email gets the same generic `401` (`APP-100`, `Incorrect email or password`), and a blank email gets `400`.

### Production Guards

With `NODE_ENV=production`, or with `NODE_ENV` unset (only an explicit `development` or `test` skips them), the app refuses to boot (environment validation in `src/core/config/env.schema.ts`) when:
- `JWT_SECRET` has fewer than 32 non-blank characters or is a value published in the repository (`.env.example`, `test/.env.e2e`, CI);
- `CLEANUP_API_KEY` or `HEALTH_API_KEY` is one of the example values;
- `ALLOWED_ORIGINS` is unset, empty or contains `*`: list the allowed origins (empty items, such as a trailing comma, are ignored).

With `NODE_ENV` unset the error also says so; set `NODE_ENV=development` for a local run.

`npx prisma db seed` creates `admin@admin.com` with `SEED_ADMIN_PASSWORD` (default `admin123`, for local development). With `NODE_ENV=production` it stops before connecting unless `SEED_ADMIN_PASSWORD` is set to something else. A seed run elsewhere (a laptop, CI) still creates the admin with `admin123`, and running the seed again never changes an existing password, so on startup in production `DefaultAdminPasswordCheck` (`src/users/application/services`) verifies the active `admin@admin.com` and every other active user with the `ADMIN` role (the seed admin renamed, for one) against `admin123` with argon2 and refuses to start if one matches. Change that password or deactivate the user.

## Session Revocation on Credential Change

Changing a user's password or moving the user out of `ACTIVE` (`PATCH /api/v1/users/:id` with `password`, or `status` `INACTIVE`/`PENDING`) ends every session the user had: `UpdateUserUseCase` publishes `users.user.credentials-changed` after the update, and the Auth `UserCredentialsChangedListener` runs `LogoutAllUseCase` (blacklists each session's current `jti` and its `sid`, revokes the refresh tokens and the sessions). Old access and refresh tokens get `401` right away. If the revocation fails the request fails too, so the same `PATCH` can be retried. Deleting a user does the same through `users.user.deleted`. Replaying a refresh token of a revoked session (logout, password change, deactivation, eviction) gets `401` without the reuse cascade, so whoever holds an old token cannot log the user out of the sessions opened afterwards; a rotated token reused while its session is still active keeps revoking every session of the user.

## Password Reset and E-mail Verification

Public routes in `AccountController` (`src/auth/interface/controllers`). The links carry a 32-byte hex opaque token; the database (`auth.account_tokens`) stores only its SHA-256. Each token works once (atomic consume: of two calls with the same token only one succeeds), a new token invalidates the earlier ones of the same type, and the auth cleanup job deletes expired and used ones.

| Route | Response | Effect |
|---|---|---|
| `POST /api/v1/auth/forgot-password` `{ email }` | `202`, always the same message | If the e-mail belongs to a non-deleted user (any status), sends the `AUTH_PASSWORD_RESET_URL` link with `?token=`, valid for `AUTH_PASSWORD_RESET_TOKEN_TTL` (default `30m`) |
| `POST /api/v1/auth/reset-password` `{ token, password }` | `204`, or `400` `Invalid or expired token` | Changes the password, ends every session (as the password `PATCH` does), sets `emailVerifiedAt` and activates a `PENDING` user |
| `POST /api/v1/auth/verify-email` `{ token }` | `204`, or `400` | Sets `emailVerifiedAt` and activates a `PENDING` user; an `INACTIVE` one stays inactive |
| `POST /api/v1/auth/verify-email/resend` `{ email }` | `202`, always the same message | If the user exists and is not verified, sends the `AUTH_EMAIL_VERIFICATION_URL` link, valid for `AUTH_EMAIL_VERIFICATION_TOKEN_TTL` (default `12h`) |

- `POST /api/v1/users` sends the verification e-mail to the new user (`users.user.created` → `UserCreatedListener`) without waiting for it.
- Changing the e-mail through `PATCH /api/v1/users/:id` clears `emailVerifiedAt` and, in the same transaction, deletes the unused reset and verification tokens: a link sent to the old address stops working. A token being issued during the change waits for it (per-user lock and `FOR SHARE`) and is not sent to the old e-mail.
- `forgot-password`, `reset-password`, `verify-email` and `verify-email/resend` accept 5 calls per 15 min per IP (per user when authenticated); then `429` with `Retry-After`.
- So the answer does not reveal which e-mails exist, `forgot-password` and the resend do not wait for the e-mail, and a failed send only reaches the log.
- `AUTH_REQUIRE_VERIFIED_EMAIL=true` makes the login of a user without `emailVerifiedAt` answer `403` `Email not verified`. Off by default.

**E-mail.** Messages go through the `MAILER` port (`src/core/mail/mailer.port.ts`), picked by `MAIL_DRIVER`:

| `MAIL_DRIVER` | Adapter | Use |
|---|---|---|
| `log` (default) | `LogMailer` | Dev and tests: nothing leaves the process. Logs the masked recipient and the subject; outside production, the body with the link too |
| `resend` | `ResendMailer` | Production: `POST https://api.resend.com/emails` with `RESEND_API_KEY` (required with this driver) and sender `MAIL_FROM`, on a domain verified in Resend |

## Refresh Token Transport

`POST /api/v1/auth/login` and `POST /api/v1/auth/refresh` set two `HttpOnly` cookies: `accessToken` and `refreshToken` (the latter scoped to `Path=/api/v1/auth`, so the browser only sends it to the auth routes).

| `AUTH_REFRESH_TOKEN_IN_BODY` | Response body of login/refresh | Where refresh/logout read the refresh token |
|---|---|---|
| `false` (default) | `{ accessToken }` | `refreshToken` cookie only; a `refreshToken` in the body is ignored |
| `true` | `{ accessToken, refreshToken }` | `refreshToken` in the body, then the cookie |

Keep it off for browsers: a refresh token that JavaScript can read loses the protection of the `HttpOnly` cookie, and ignoring the body when the flag is off keeps that surface closed (a stolen token cannot be replayed through the body either). Turn it on only for clients that cannot keep cookies (for example native mobile apps), which then store the token themselves. Only the string `true` (any case) turns it on; `false` or unset keeps it off.

```bash
# Browser (default): the cookie jar carries the refresh token
curl -c jar -b jar -X POST http://localhost:3000/api/v1/auth/login \
  -H 'Content-Type: application/json' -d '{"email":"admin@example.com","password":"..."}'
curl -c jar -b jar -X POST http://localhost:3000/api/v1/auth/refresh
```

## Login Audit Retention

Every login attempt writes a row to `auth.login_audits` with the IP and the User-Agent, which are personal data. `PrismaLoginAuditRepository` is one of the `CLEANABLE_TOKEN_REPOSITORIES`, so the auth cleanup job (the scheduler and `POST /api/v1/auth/cleanup`) deletes attempts older than `LOGIN_AUDIT_RETENTION_DAYS` (default `90`, a positive integer). Raise it if an investigation or a legal rule needs a longer history.

## Generating a JWT for Development

A small helper script is provided at `scripts/generate-token.ts`. It is also available via the Makefile:
```bash
make auth-token
```
The script prints a ready-to-use token and the payload used for signing. Edit the `payload` constant in the script to simulate different users, roles, and permissions:
```typescript
const payload = {
  sub: 'user-123',
  email: 'test@example.com',
  roles: ['ADMIN'],
  permissions: ['health:read', 'integrations:write'],
  // Required: the API rejects a token without them
  jti: randomUUID(),
  sid: randomUUID(),
};
```

## Using the Token in Requests

### cURL
```bash
TOKEN=$(npx ts-node scripts/generate-token.ts | grep -E '^ey' | head -n1)
curl -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/v1/auth/sessions
```

### Postman / Insomnia
1. Create a request.
2. In the **Authorization** tab select **Bearer Token**.
3. Paste the token generated by the script (do **not** include the word *Bearer* – the client adds it automatically).

### Swagger UI
The Swagger module is already configured with `@ApiBearerAuth()` for protected endpoints. Click the lock icon, paste the token (only the value), and click **Authorize**.

## Testing the Authentication Layer

### Unit Tests
- `src/auth/infrastructure/strategies/jwt.strategy.spec.ts` – validates payload handling and secret usage.
- `src/auth/interface/guards/jwt-auth.guard.spec.ts` – ensures the guard returns 401 when the token is missing or invalid.
- `src/auth/interface/guards/roles.guard.spec.ts` – covers role checks, including scenarios with empty role arrays.

### End-to-End (E2E) Test
Located at `test/users.e2e-spec.ts`:
```typescript
const loginRes = await request(app.getHttpServer() as never)
  .post('/api/v1/auth/login')
  .send({ email: 'admin@example.com', password });

await request(app.getHttpServer() as never)
  .get('/api/v1/users?page=1&limit=10')
  .set('Authorization', `Bearer ${loginRes.body.data.accessToken}`)
  .expect(200);
```
The test performs a real login, guaranteeing the same secret and configuration used by the application.

## Next Steps

- **Micro-service Auth** – extract token issuance into a dedicated Auth micro-service and use the same guard strategy across all services.
- **Refresh Tokens** – implement a refresh-token flow and a token blacklist for revocation.
- **Seed Users** – add a Prisma seed script to create default users with various roles for manual testing.

---

> **Tip**: keep `scripts/generate-token.ts` out of the production build (it is already excluded via `tsconfig.build.json`). This makes the script available for developers without affecting the compiled bundle.
