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

## Social Login (OIDC)

Login with **Google** (personal accounts), **Google Workspace** (restricted by domain), **Apple** and **Microsoft Entra ID** (single and multi-tenant), through authorization code + PKCE (S256) + `state` + `nonce` with the `openid-client` library. A social login ends in the same `SessionOpenerService` as the password login: it opens the session within `AUTH_MAX_ACTIVE_SESSIONS`, sets the same `accessToken`/`refreshToken` cookies, writes the login audit, and works the same with refresh, logout and `GET /api/v1/auth/sessions`. Full spec in `.specs/features/auth-oidc-social-login/`.

### Feature flags per login method

| Method | Flag | Default |
|---|---|---|
| Password (`POST /api/v1/auth/login`) | `AUTH_PASSWORD_LOGIN_ENABLED` | `true` |
| Google | `OIDC_GOOGLE_ENABLED` | `false` |
| Google Workspace | `OIDC_GOOGLE_WORKSPACE_ENABLED` | `false` |
| Apple | `OIDC_APPLE_ENABLED` | `false` |
| Microsoft Entra ID | `OIDC_MICROSOFT_ENABLED` | `false` |

They accept only `true` or `false` (any case); any other value (`ture`) fails the boot instead of switching the login off silently, and so does turning every method off. A method that is off answers `404`, like a route that does not exist, and is left out of `GET /api/v1/auth/providers` (a public route listing the enabled methods, e.g. `{ "providers": ["password", "google"] }`). The session routes (refresh, logout, sessions) keep working with the password login off, and turning a method off does not end the sessions it opened.

### Flow

1. The front end sends the browser to `GET /api/v1/auth/oidc/<provider>/authorize?redirect=/dashboard` (`redirect` is optional and only a relative path; an absolute URL, `//host` or `\` is ignored).
2. The API sets the `oidc_tx` cookie (`HttpOnly`, `Path=/api/v1/auth/oidc`, lifetime `OIDC_TRANSACTION_TTL`, default `10m`): a JWT holding `state`, `nonce`, the `code_verifier` and a `jti`, signed with a key derived from `JWT_SECRET` (it never passes as an access token). It answers `302` to the provider; in the access log the `state` and `nonce` of the `Location` show as `REDACTED`.
3. The provider comes back to `GET /api/v1/auth/oidc/<provider>/callback` (Apple uses `POST`, `form_post`). The API clears `oidc_tx`, checks `state`, marks the `jti` as used in Redis (`SET NX PX` until `OIDC_TRANSACTION_TTL` runs out; a second callback with the same cookie gets `invalid_state` before reaching the provider), exchanges the `code` with the `code_verifier` and validates the ID token (signature against the JWKS, `iss`, `aud`, `exp`, `nonce`).
4. Success: session cookies and `302` to `OIDC_SUCCESS_REDIRECT_URL` + `redirect`. Failure: `302` to `OIDC_ERROR_REDIRECT_URL?error=<code>`, with a `FAILED` audit and a `warn` log (no tokens).

Error codes: `access_denied` (the user cancelled), `invalid_state` (cookie missing, expired, of another flow or replayed), `invalid_token` (failed exchange or ID token, a used `code` included), `domain_not_allowed`, `tenant_not_allowed`, `email_not_verified`, `account_not_found`, `inactive_user`, `provider_unavailable` (discovery, JWKS or exchange down or slower than `OIDC_HTTP_TIMEOUT_MS`).

### User and identity

- External identities live in `auth.external_identities`, unique per (`provider`, `subject`) and one per provider per user. Once linked, the login uses the identity's user, even if the e-mail changed at the provider.
- **First login**: with `OIDC_LINK_BY_EMAIL=true` (default) it links to the user with the same e-mail **only** when the provider asserts `email_verified` (Google, Workspace, Apple) and the e-mail proves current ownership. For consumer Google that means `@gmail.com` only: a Google account can carry any address, verified once at sign-up, and whoever left the company keeps it; company accounts come in through Workspace, checked by `hd`. Outside Gmail the Google login still requires `email_verified` and creates a user, but never links by e-mail. Otherwise it creates an `ACTIVE` user **without password and without any role or permission**: `@Roles`/`@Permissions` routes answer `403` until an admin grants roles; authenticated-only routes work. Name and avatar are filled in only on creation.
- **An account created only by untrusted identities gets no link**: an account without password whose identities never proved the e-mail (Entra, or Google outside Gmail) answers `account_not_found` to a verified Google/Apple login with the same e-mail. Otherwise whoever creates the account through Entra with the victim's e-mail (pre-account hijacking) would later receive the victim's login. An account without password nor identity (created by an admin or a seed) stays linkable.
- **Password set by an admin** (`PATCH /api/v1/users/:id` with `password`): the account becomes joinable by e-mail, so the identities that do not prove the e-mail (Entra, Google outside Gmail) are removed and every session ends (sessions do not record the login method). The rule lives in `RemoveUntrustedIdentitiesUseCase`, for the password reset to reuse.
- **Apple relay e-mail** (`@privaterelay.appleid.com`, "Hide My Email"): the address is unique to the app and proves no ownership of another account, so it never links by e-mail; a new user is created.
- **Entra ID never links by e-mail** (Entra's `email` claim is not verified, the nOAuth attack): the user is identified by `<tid>:<oid>`, and an e-mail already taken answers `account_not_found`.
- An `INACTIVE`/`PENDING` or deleted user cannot log in (`inactive_user`), as with the password login. A user created through OIDC who tries `POST /login` gets `401`, like a wrong password.

### Per-provider configuration

```bash
OIDC_CALLBACK_BASE_URL=https://api.example.com      # callback: <base>/api/v1/auth/oidc/<provider>/callback
OIDC_SUCCESS_REDIRECT_URL=https://app.example.com/
OIDC_ERROR_REDIRECT_URL=https://app.example.com/login
OIDC_GOOGLE_ENABLED=true
OIDC_GOOGLE_CLIENT_ID=...
OIDC_GOOGLE_CLIENT_SECRET=...
OIDC_GOOGLE_WORKSPACE_ENABLED=true                 # its own credentials
OIDC_GOOGLE_WORKSPACE_ALLOWED_DOMAINS=acme.com     # checks the hd claim; the e-mail alone is not enough
OIDC_APPLE_ENABLED=true
OIDC_APPLE_CLIENT_ID=com.acme.web                  # Services ID
OIDC_APPLE_TEAM_ID=...
OIDC_APPLE_KEY_ID=...
OIDC_APPLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n..."  # .p8; the ES256 client_secret is signed per exchange
OIDC_MICROSOFT_ENABLED=true
OIDC_MICROSOFT_TENANT=organizations                # or the tenant GUID (single tenant)
OIDC_MICROSOFT_ALLOWED_TENANT_IDS=<tid>,<tid>      # required for multi-tenant; * allows any tenant
```

Apple requires HTTPS and gets the `oidc_tx` cookie as `SameSite=None; Secure`, because it posts the callback from its own site. Personal Microsoft accounts (`consumers`) are refused, and `OIDC_MICROSOFT_TENANT` only takes the tenant GUID, `organizations` or `common`: any other value (the `contoso.onmicrosoft.com` domain included) fails the boot.

The single-use `state` needs Redis. In production, with any social login on, `CACHE_ENABLED=false` fails the boot; in development it only logs a warning, and the `jti` is not recorded: the same cookie can be presented again within `OIDC_TRANSACTION_TTL`, stopped only by the provider's single-use `code` and the `code_verifier` (PKCE). With the cache on and Redis down (or still connecting right after boot), the callback fails closed with `provider_unavailable`; the password login keeps working. Each provider's discovery runs on its first login only: the API boots without external network.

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
