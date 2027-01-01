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
   # Optional: per-account lockout and the delay of a refusal without a hash (see below)
   AUTH_LOCKOUT_MAX_ATTEMPTS=5
   AUTH_LOCKOUT_WINDOW=15m
   AUTH_LOCKOUT_BASE_DURATION=1m
   AUTH_LOCKOUT_MAX_DURATION=15m
   AUTH_LOGIN_REJECT_DELAY_MS=12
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

## Password Policy

Every place that sets a password goes through the same `PasswordPolicy` (`src/users/application/services/password-policy.ts`): user creation (`POST /api/v1/users`), password change (`PATCH /api/v1/users/:id` with `password`) the password reset (`POST /api/v1/auth/reset-password`, through `USER_ACCOUNT_WRITER`, with the user's current e-mail and name) and any new flow that sets one (`PasswordPolicy` is exported by `UsersModule`; call `assertAcceptable(password, { email, name })` before hashing). The rules follow NIST SP 800-63B:

- length between `PASSWORD_MIN_LENGTH` (default `8`; NIST rev. 4 asks for `15` when the password is the only factor, raise it if so) and `PASSWORD_MAX_LENGTH` (default `64`), counted in Unicode code points (an emoji counts as 1);
- no composition rules (upper case, digit, symbol); spaces are allowed;
- must not equal, ignoring case and surrounding spaces, the email, the part before `@` or the name; on a change, the name/email the user has after the `PATCH`;
- must not appear in Have I Been Pwned (Pwned Passwords).

The HIBP lookup uses k-anonymity: the SHA-1 is computed locally, only its first 5 hex chars go to `https://api.pwnedpasswords.com/range/{prefix}` (with `Add-Padding: true`) and the suffix is compared in the app. The local rules run first, so a short password or one equal to the email never makes a call.

| Variable | Default | Effect |
|---|---|---|
| `PASSWORD_MIN_LENGTH` | `8` | 8 to 64 |
| `PASSWORD_MAX_LENGTH` | `64` | up to 1024; not less than the minimum |
| `PASSWORD_BREACH_CHECK_ENABLED` | `true` | `false` makes no network call |
| `PASSWORD_BREACH_CHECK_TIMEOUT_MS` | `1500` | deadline of the HIBP call |
| `PASSWORD_BREACH_CHECK_FAIL_OPEN` | `true` | HIBP down, slow or non-2xx: `true` accepts the password and logs a `warn` (no password, hash or prefix); `false` answers `503` |

Errors: `400` with `APP-300` and one message per rule (`Password must be at least 8 characters`, `Password must be at most 64 characters`, `Password must not match your email or name`, `This password has appeared in a data breach; choose a different one`; the breach count is never revealed). Failing closed, `503` `APP-004` (`Password breach check unavailable; try again later`). The policy applies only when a password is set: older passwords still log in. The seed (`prisma/seed.ts`) checks `SEED_ADMIN_PASSWORD` (or `admin123`) with the same policy and `PASSWORD_*` variables and fails with `Refusing to seed admin@admin.com: <reason>` when it is refused; with HIBP on (the default when the variable is unset) `admin123` is refused as breached, which is why `.env.example` turns the check off. A `PATCH` with an empty `password` gets `400`. Tests never call the real HIBP (`test/.env.e2e` and `vitest.setup.ts` turn the check off; `test/password-policy.e2e-spec.ts` stubs `fetch`).

## Session Revocation on Credential Change

Changing a user's password or moving the user out of `ACTIVE` (`PATCH /api/v1/users/:id` with `password`, or `status` `INACTIVE`/`PENDING`) ends every session the user had: `UpdateUserUseCase` publishes `users.user.credentials-changed` after the update, and the Auth `UserCredentialsChangedListener` runs `LogoutAllUseCase` (blacklists each session's current `jti` and its `sid`, revokes the refresh tokens and the sessions). Old access and refresh tokens get `401` right away. If the revocation fails the request fails too, so the same `PATCH` can be retried. Deleting a user does the same through `users.user.deleted`. Replaying a refresh token of a revoked session (logout, password change, deactivation, eviction) gets `401` without the reuse cascade, so whoever holds an old token cannot log the user out of the sessions opened afterwards; a rotated token reused while its session is still active keeps revoking every session of the user.

## Password Reset and E-mail Verification

Public routes in `AccountController` (`src/auth/interface/controllers`). The links carry a 32-byte hex opaque token; the database (`auth.account_tokens`) stores only its SHA-256. Each token works once (atomic consume: of two calls with the same token only one succeeds), a new token invalidates the earlier ones of the same type, and the auth cleanup job deletes expired and used ones.

| Route | Response | Effect |
|---|---|---|
| `POST /api/v1/auth/forgot-password` `{ email }` | `202`, always the same message | If the e-mail belongs to a non-deleted user (any status), sends the `AUTH_PASSWORD_RESET_URL` link with `?token=`, valid for `AUTH_PASSWORD_RESET_TOKEN_TTL` (default `30m`) |
| `POST /api/v1/auth/reset-password` `{ token, password }` | `204`; `400` `Invalid or expired token`; `400` from `PasswordPolicy`; `503` with `Retry-After` when the argon2 queue is full | Changes the password, ends every session (as the password `PATCH` does), sets `emailVerifiedAt` and activates a `PENDING` user. The password goes through `PasswordPolicy` and the hash through the argon2 queue before the token is spent: a policy refusal, a fail-closed HIBP `503` or a full queue keep the link valid for another try. On success it clears the login lockout (`failedLoginCount`, `firstFailedAt` and `lockedUntil`), as a successful login does; a refused reset leaves it as it is |
| `POST /api/v1/auth/verify-email` `{ token }` | `204`, or `400` | Sets `emailVerifiedAt` and activates a `PENDING` user; an `INACTIVE` one stays inactive |
| `POST /api/v1/auth/verify-email/resend` `{ email }` | `202`, always the same message | If the user exists and is not verified, sends the `AUTH_EMAIL_VERIFICATION_URL` link, valid for `AUTH_EMAIL_VERIFICATION_TOKEN_TTL` (default `12h`) |

- `POST /api/v1/users` sends the verification e-mail to the new user (`users.user.created` → `UserCreatedListener`) without waiting for it.
- Changing the e-mail through `PATCH /api/v1/users/:id` clears `emailVerifiedAt` and, in the same transaction, deletes the unused reset and verification tokens: a link sent to the old address stops working. A token being issued during the change waits for it (per-user lock and `FOR SHARE`) and is not sent to the old e-mail.
- `forgot-password`, `reset-password`, `verify-email` and `verify-email/resend` accept 5 calls per 15 min per IP (per user when authenticated); then `429` with `Retry-After`.
- So the answer does not reveal which e-mails exist, `forgot-password` and the resend do not wait for the e-mail, and a failed send only reaches the log.
- `AUTH_REQUIRE_VERIFIED_EMAIL=true` makes the password login of a user without `emailVerifiedAt` answer `403` `Email not verified`. Off by default. The social login does not read this flag: the provider already identified the user, so a user created by Entra ID (no `emailVerifiedAt`) logs in through Entra even with the flag on.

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

## Per-Account Lockout

On top of the IP throttler, login counts wrong passwords per account in `auth.users` (`failedLoginCount`, `firstFailedAt`, `lockedUntil`), so many IPs cannot try passwords on one account without limit:

- `AUTH_LOCKOUT_MAX_ATTEMPTS` (default `5`) wrong passwords within `AUTH_LOCKOUT_WINDOW` (default `15m`, counted from the first failure) lock the account for `AUTH_LOCKOUT_BASE_DURATION` (default `1m`).
- Each failure after a lock (within the window, which restarts at the end of the lock) doubles it (1m, 2m, 4m...), up to `AUTH_LOCKOUT_MAX_DURATION` (default `15m`, never shorter than the base).
- Each failure is a single `UPDATE ... RETURNING` on the user row: failures at the same time wait for the row lock and are all counted.
- While locked, any login (the right password included) gets the same `401 Incorrect email or password` as a wrong password, without verifying the hash, and is not counted.
- A successful login clears the three columns. An inactive user with the right password (`403`) is not counted. The social login neither reads nor counts the lock.
- Attempts refused by the lock go to `auth.login_audits` with status `LOCKED` and the `userId`; the failure that starts a lock logs a `warn` with the `userId` and `lockedUntil`, without the e-mail.

### A delay instead of the dummy hash

An unknown e-mail or a locked account does not run argon2: the answer comes, through `setTimeout`, after `max(AUTH_LOGIN_REJECT_DELAY_MS, EMA)` plus up to 10% at random. That wait runs inside the argon2 queue (`PasswordHasher.runInQueue`, see [argon2 Cost and Login Saturation](#argon2-cost-and-login-saturation)): it waits in the same queue, holds the slot for about a check and gets the same `503` when the queue is full, so under load a direct refusal does not stand out from a real account. A wrong password on an existing account still verifies the real hash.

The EMA (`LoginRejectDelay`, `src/auth/application/services/login-reject-delay.service.ts`) is the exponential moving average (alpha 0.1), in memory per instance, of the time of each real `argon2.verify`, measured inside the queue slot (without the wait in the queue, which would inflate the average under load): wrong passwords and successful logins, with no extra hash. On boot a single hash of a random password, with the current parameters, gives the first value. A sample over 5x the EMA (a GC pause) is discarded; the 3rd in a row is kept, so the EMA climbs back if the first value was too low. `AUTH_LOGIN_REJECT_DELAY_MS` (default `12`) is only the floor. Tests use a `0` floor (`test/.env.e2e`), and the service is tested with fake timers and a mocked clock.

The default floor comes from timing `argon2.verify` with the previous parameters (`m=65536,t=3,p=4`), 40 runs after a warm-up; with the current ones (m=19456, t=2, p=1) argon2 costs less and the EMA follows on its own (measured below):

| Environment | p50 | p90 | max |
| --- | --- | --- | --- |
| Apple M5, host | 18.5 ms | 19.9 ms | 24.1 ms |
| Apple M5, Docker `node:26-alpine` | 18.4 ms | 19.1 ms | 22.6 ms |
| Apple M5, Docker `node:26-alpine` with `--cpus=1` | 99.9 ms | 103.6 ms | 106.3 ms |

End to end with the adaptive delay (M5 with background load, local Postgres, 200 interleaved samples; the EMA in the app settled at ~47 ms):

| Floor | Wrong password p50 / p95 | Unknown e-mail p50 / p95 | Locked account p50 / p95 |
| --- | --- | --- | --- |
| 18 ms | 62.7 / 71.1 ms | 57.2 / 63.1 ms | 61.3 / 67.4 ms |
| 0 ms | 58.1 / 65.4 ms | 53.1 / 57.4 ms | 56.5 / 61.3 ms |

The EMA covers argon2 only: the lockout queries (the lock check and the count `UPDATE`, which an unknown e-mail skips) leave a ~4–5 ms gap, measurable with tens of samples. The IP throttler and the lock itself limit the samples per account.

With the current parameters (production image, `--cpus 2`, throwaway Postgres and Redis, no load, 200 interleaved samples of each; `argon2.verify` p50 13.3 ms in the container) the default floor is now `12`, just under `verify`, so the EMA decides:

| Floor | Wrong password p50 / p95 | Unknown e-mail p50 / p95 | Locked account p50 / p95 |
| --- | --- | --- | --- |
| 18 ms (previous) | 19.5 / 23.8 ms | 23.1 / 26.1 ms | 23.5 / 26.3 ms |
| 12 ms (default) | 18.0 / 21.5 ms | 19.7 / 22.8 ms | 20.0 / 23.5 ms |
| 0 ms | 18.0 / 21.9 ms | 19.7 / 22.4 ms | 19.6 / 23.0 ms |

With the old 18 ms floor, above the new argon2 cost, a direct refusal was ~3.6 ms slower than a wrong password; with 12 ms the gap is ~1.7 ms (the up to 10% jitter and the lockout `UPDATE`).

## Social Login (OIDC)

Login with **Google** (personal accounts), **Google Workspace** (restricted by domain), **Apple** and **Microsoft Entra ID** (single and multi-tenant), through authorization code + PKCE (S256) + `state` + `nonce` with the `openid-client` library. A social login ends in `SessionOpenerService`, with the same rules as the password login: it opens the session within `AUTH_MAX_ACTIVE_SESSIONS`, sets the same `accessToken`/`refreshToken` cookies, writes the login audit, and works the same with refresh, logout and `GET /api/v1/auth/sessions`. Full spec in `.specs/features/auth-oidc-social-login/`.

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
3. The provider comes back to `GET /api/v1/auth/oidc/<provider>/callback` (Apple uses `POST`, `form_post`). The API clears `oidc_tx`, checks `state`, marks the `jti` as used with an `INSERT` into `auth.oidc_consumed_transactions` (a second callback with the same cookie violates the key and gets `invalid_state` before reaching the provider; with the database down the callback fails closed, like the rest of auth), exchanges the `code` with the `code_verifier` and validates the ID token (signature against the JWKS, `iss`, `aud`, `exp`, `nonce`).
4. Success: session cookies and `302` to `OIDC_SUCCESS_REDIRECT_URL` + `redirect`. Failure: `302` to `OIDC_ERROR_REDIRECT_URL?error=<code>`, with a `FAILED` audit and a `warn` log (no tokens).

Error codes: `access_denied` (the user cancelled), `invalid_state` (cookie missing, expired, of another flow or replayed), `invalid_token` (failed exchange or ID token, a used `code` included), `domain_not_allowed`, `tenant_not_allowed`, `email_not_verified`, `account_not_found`, `inactive_user`, `provider_unavailable` (discovery, JWKS or exchange down or slower than `OIDC_HTTP_TIMEOUT_MS`).

### User and identity

- External identities live in `auth.external_identities`, unique per (`provider`, `subject`) and one per provider per user. Once linked, the login uses the identity's user, even if the e-mail changed at the provider.
- **First login**: with `OIDC_LINK_BY_EMAIL=true` (default) it links to the user with the same e-mail **only** when the provider asserts `email_verified` (Google, Workspace, Apple) and the e-mail proves current ownership. For consumer Google that means `@gmail.com` only: a Google account can carry any address, verified once at sign-up, and whoever left the company keeps it; company accounts come in through Workspace, checked by `hd`. Outside Gmail the Google login still requires `email_verified` and creates a user, but never links by e-mail. Otherwise it creates an `ACTIVE` user **without password and without any role or permission**: `@Roles`/`@Permissions` routes answer `403` until an admin grants roles; authenticated-only routes work. Name and avatar are filled in only on creation.
- **An account created only by untrusted identities gets no link**: an account without password whose identities never proved the e-mail (Entra, or Google outside Gmail) answers `account_not_found` to a verified Google/Apple login with the same e-mail. Otherwise whoever creates the account through Entra with the victim's e-mail (pre-account hijacking) would later receive the victim's login. An account without password nor identity (created by an admin or a seed) stays linkable.
- **Password set by an admin or by the password reset** (`PATCH /api/v1/users/:id` with `password`, or `POST /api/v1/auth/reset-password`): the account becomes joinable by e-mail, so the identities that do not prove the e-mail (Entra, Google outside Gmail) are removed and every session ends (sessions do not record the login method). Both paths publish `UserCredentialsChangedEvent` with `passwordSet`, and the listener calls `RemoveUntrustedIdentitiesUseCase`. A successful reset also clears the account lockout.
- **`emailVerifiedAt` of the created user (D-13)**: set on creation when the provider proves the e-mail (verified Gmail, Workspace, Apple, relay included); not set for Entra ID nor Google outside Gmail. Linking to an existing account leaves its `emailVerifiedAt` unchanged.
- **Apple relay e-mail** (`@privaterelay.appleid.com`, "Hide My Email"): the address is unique to the app and proves no ownership of another account, so it never links by e-mail; a new user is created.
- **Entra ID never links by e-mail** (Entra's `email` claim is not verified, the nOAuth attack): the user is identified by `<tid>:<oid>`, and an e-mail already taken answers `account_not_found`.
- An `INACTIVE`/`PENDING` or deleted user cannot log in (`inactive_user`), as with the password login. A user created through OIDC (no password) who tries `POST /login` gets `401`, like a wrong password: the same delay in the argon2 queue, counted toward the lock and never rehashed.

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

The single-use `state` lives in Postgres, so the social login does not depend on Redis (`CACHE_ENABLED` may stay `false`). Expired rows (`expiresAt` = use + `OIDC_TRANSACTION_TTL`) are deleted by the auth cleanup job, along with the blacklist. Each provider's discovery runs on its first login only: the API boots without external network.

## Login Audit Retention

Every login attempt writes a row to `auth.login_audits` with the IP and the User-Agent, which are personal data. `PrismaLoginAuditRepository` is one of the `CLEANABLE_TOKEN_REPOSITORIES`, so the auth cleanup job (the scheduler and `POST /api/v1/auth/cleanup`) deletes attempts older than `LOGIN_AUDIT_RETENTION_DAYS` (default `90`, a positive integer). Raise it if an investigation or a legal rule needs a longer history.

## argon2 Cost and Login Saturation

Passwords use argon2id with the OWASP minimum by default: `ARGON2_MEMORY_KIB=19456` (19 MiB), `ARGON2_TIME_COST=2`, `ARGON2_PARALLELISM=1` (`Argon2PasswordHasher`, `src/users/infrastructure/crypto`); below m=19456 or t=2 the app refuses to boot. The seed (`prisma/seed.ts`) and the tests (`test/utils/hash-password.ts`) use the same values. A hash stored with other parameters (the previous default was m=64 MiB, t=3, p=4) still works: after a successful login, `LoginUseCase` calls the Users `USER_PASSWORD_REHASHER`, which stores a hash with the current parameters only while the stored hash is still the verified one (`updateMany` with the old hash in the `where`), so a concurrent password change is never undone. The rehash runs in the background after the session is created, without delaying the response; a failure (a full queue, for one) only logs an error and waits for the next login. When a concurrent login of the same user already rehashed the verified hash, the session check refuses the old one; the login then re-reads the stored hash and, when it has the current parameters and accepts the password, tries the session once more with it. An unknown e-mail and a locked account wait the EMA inside the same queue (previous section); until its first successful login, an account with an old hash costs the old price (~4x) and stands out by timing.

Each instance computes at most `ARGON2_MAX_CONCURRENCY` hashes at a time (default: the available CPUs, `os.availableParallelism()`, which follows the container `--cpus`, capped at `UV_THREADPOOL_SIZE - 1`) and queues up to `ARGON2_MAX_QUEUE` more (default: 16 x the concurrency, a wait of about 16 hashes). With the queue full, login, user creation and password change get `503` `APP-004` with `Retry-After: 1` at once, without hashing; known and unknown e-mails and locked accounts go through the same queue, so the `503` reveals no account. The limit is per process: with several replicas the capacity adds up.

`UV_THREADPOOL_SIZE`: argon2 runs on the libuv thread pool (default 4), the one `dns.lookup` (used by pg to connect by host name), `fs` and async crypto also use. With the limit below the pool size at least one thread stays free for them, so on 2 vCPU (concurrency 2) nothing needs changing. On machines with more CPUs, to use them all, raise the pool before Node starts, e.g. `UV_THREADPOOL_SIZE=<CPUs + 2>` in the container environment. Without a limit, in the original load test (p=4), 10 concurrent logins took the pool and the CPUs and the pg pool timed out opening connections.

Load test (production image, `--cpus 2 --memory 2g`, throwaway Postgres and Redis, k6 closed-loop VUs, 5 s timeout, 2000 users):

| Scenario | Before (develop, m=64 MiB, t=3, p=4) | After (m=19 MiB, t=2, p=1, queue) |
|---|---|---|
| 10 VUs, all correct passwords | 11.5 RPS, p50 819 ms, p95 1090 ms | 101 RPS, p50 96 ms, p95 123 ms |
| 25 VUs, all correct passwords | 11.2 RPS, p95 2694 ms, 4.1% timeouts | 107 RPS, p50 228 ms, p95 273 ms, no errors |
| 25 VUs, 20% wrong passwords | (10 VUs: 11.5 RPS, p95 1009 ms) | 91.5 RPS, p95 384 ms, no errors |
| 10 VUs, first login of old hashes (rehash) | — | 13 RPS, p95 922 ms, no errors; the 525 users who logged in now have m=19456,t=2,p=1 |
| 50 / 100 VUs | (not sustained: 5 s timeouts from 15 VUs) | about 65 successful logins/s; the rest get `503` at p50 9 ms / 75 ms, no timeouts or 500s; `GET /health` during 50 VUs: p95 41 ms (before, at 25 VUs: 76 ms) |

With the queue full, a client retrying at once without honoring `Retry-After` still costs about 1 ms of CPU per `503` (the user lookup and the response), and 50 closed-loop VUs take about 40% of the login throughput that way; the per-IP throttler (`THROTTLE_LIMIT`, off in the test) is the defense against that volume.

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
