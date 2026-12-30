# Prisma & Database Strategy

This template uses [Prisma ORM](https://www.prisma.io/) as the primary layer to interact with the PostgreSQL database.

## Architecture & Configuration

The core Prisma service is located at `src/core/infrastructure/persistence/prisma/prisma.service.ts`.
This service implements NestJS lifecycle hooks to automatically connect to the database upon startup and gracefully disconnect upon application shutdown.

### 1. Connecting (`OnModuleInit`)
During startup, `$connect()` is executed. If it fails, the application will crash explicitly, preventing a "zombie" API state where the web server is running but the database is unreachable.

### 2. Disconnecting (`OnModuleDestroy`)
When gracefully shutting down (e.g., via SIGTERM), `$disconnect()` ensures all connection pools are properly closed.

### 3. Pool limits and timeouts
Prisma talks to Postgres through a `pg` pool (`@prisma/adapter-pg`). Its limits come from the env schema, so a slow or unreachable database, or an exhausted pool, fails the request instead of hanging it with no deadline:

| Variable | Default | Effect |
| --- | --- | --- |
| `DATABASE_POOL_MAX` | `10` | Connections per instance. Instances × this must stay below the server's `max_connections`. |
| `DATABASE_CONNECTION_TIMEOUT_MS` | `5000` | Wait for a free connection (or to open one); then the query fails. |
| `DATABASE_IDLE_TIMEOUT_MS` | `10000` | An idle connection is closed after this. |
| `DATABASE_STATEMENT_TIMEOUT_MS` | `15000` | Postgres `statement_timeout`; the client gives up 1 s later (`query_timeout`) if the server stops answering. |

All must be positive integers. The integrations health check (`PrismaHealthIndicator`) also answers down after 3 s. When one of these limits is hit, or the database cannot be reached, the API answers `503` with code `APP-004` and `Retry-After: 5` instead of a `500`; `isDatabaseUnavailable` (`src/core/infrastructure/persistence/prisma/database-unavailable.ts`) recognizes the pool wait, the statement timeout (Postgres `57014`), the client `query_timeout`, dropped connections and socket errors such as `ECONNREFUSED`. `test/database-pool-timeouts.e2e-spec.ts` runs with a pool of 1 and checks both timeouts and the `503`.

## Working with Prisma

### The Schema
Your data models should be defined in `prisma/schema/*.prisma` (multi-file schema, e.g. `prisma/schema/auth.prisma`). 
After updating models, you must generate the client:
```bash
npx prisma generate
```

### Migrations
To push changes safely in development:
```bash
npx prisma migrate dev --name <migration-name>
```

For production deployment, run `prisma migrate deploy` before rolling out the new app image. The production image cannot do it: it has no `prisma.config.ts`, where Prisma 7 reads the schema path and the datasource URL, so `prisma migrate deploy` there fails with `Could not find Prisma Schema` (and with `--schema`, `The datasource.url property is required`). Its prisma CLI and `dotenv` only come in as transitive dependencies (of `@prisma/client` and `@nestjs/config`), so do not rely on them. That is why the `Dockerfile` has a `migrate` target built from the same commit, with only the prisma CLI and `dotenv` (the versions in `package-lock.json`, same overrides) besides `prisma/` and `prisma.config.ts`. It applies the pending migrations and exits (0 also when there is nothing to apply):
```bash
docker build --target migrate -t my-api-migrate .
docker run --rm -e DATABASE_URL='postgresql://user:pass@host:5432/db?schema=public' my-api-migrate
```
In Kubernetes, run it as a Job or an init container with the same `DATABASE_URL` as the app. Locally, `npx prisma migrate deploy` does the same.

### Migration history reset (single `init`)
The migration history was squashed into one `<timestamp>_init` migration (debt 96). It also renamed `User`, `Role` and `Permission` to `users`, `roles` and `permissions` (snake_case plural, like the other `auth` tables) and turned `login_audits.status` into the `auth."LoginAuditStatus"` enum (it replaces the old `CHECK`). Everything lives in the `auth` schema with foreign keys across modules (users, roles, permissions, sessions, tokens), so it stays one migration instead of one per module.

**Breaking for existing databases:** a database created with the old migrations does not apply the `init`. Recreate it (this deletes its data), then migrate and seed:
```bash
# development database: only if you can lose its data
npx prisma migrate reset   # drops, recreates and applies init
npx prisma db seed
```
`npx prisma migrate resolve --applied <timestamp>_init` alone is **not** enough: it only marks the migration as applied, so the old table names and the text `status` column would stay and the app would fail. It must run together with the SQL below.

#### Upgrading in place (keeps the data)
For a database that must keep its data and is fully migrated with the old history (up to `20261229120100_validate_login_audits_status_check`):

1. **Back it up first** (`pg_dump`), and stop the app while you run it.
2. Run this SQL (one transaction: if any step fails, nothing changes). It renames the tables, their primary keys, unique and plain indexes (the foreign keys keep their names, which come from the referencing tables), swaps the `CHECK` for the enum and clears the migration history:
```sql
BEGIN;

-- Tables (foreign keys follow the rename; their names do not change)
ALTER TABLE "auth"."User" RENAME TO "users";
ALTER TABLE "auth"."Role" RENAME TO "roles";
ALTER TABLE "auth"."Permission" RENAME TO "permissions";

-- Primary keys (renaming the constraint renames its index)
ALTER TABLE "auth"."users" RENAME CONSTRAINT "User_pkey" TO "users_pkey";
ALTER TABLE "auth"."roles" RENAME CONSTRAINT "Role_pkey" TO "roles_pkey";
ALTER TABLE "auth"."permissions" RENAME CONSTRAINT "Permission_pkey" TO "permissions_pkey";

-- Unique and plain indexes
ALTER INDEX "auth"."User_email_key" RENAME TO "users_email_key";
ALTER INDEX "auth"."Role_name_key" RENAME TO "roles_name_key";
ALTER INDEX "auth"."Permission_name_key" RENAME TO "permissions_name_key";
ALTER INDEX "auth"."User_deletedAt_createdAt_idx" RENAME TO "users_deletedAt_createdAt_idx";

-- login_audits.status: text + CHECK -> enum (fails if a row holds another value)
CREATE TYPE "auth"."LoginAuditStatus" AS ENUM ('SUCCESS', 'FAILED');
ALTER TABLE "auth"."login_audits" DROP CONSTRAINT "login_audits_status_check";
ALTER TABLE "auth"."login_audits"
  ALTER COLUMN "status" TYPE "auth"."LoginAuditStatus"
  USING "status"::"auth"."LoginAuditStatus";

-- Migration history: forget the old migrations; the init is marked as applied next
DELETE FROM "public"."_prisma_migrations";

COMMIT;
```
3. Mark the init as applied and check that the database matches the schema (the diff must be empty):
```bash
npx prisma migrate resolve --applied 20261229032402_init
npx prisma migrate diff --from-config-datasource --to-schema prisma/schema --exit-code   # "No difference detected."
npx prisma migrate status   # "Database schema is up to date!"
```
Tested on a disposable database built with the old migrations and a few rows (users, a soft-deleted user, role, permission, the three join tables, session, refresh token, `SUCCESS`/`FAILED` audits): the diff was empty and every row and link was kept.

### Case-insensitive e-mail (`users_email_lower_key`)
E-mails are stored trimmed and in lower case (`normalizeEmail` in the `Email` value object; the user and login DTOs do the same), and `20261230120000_users_email_case_insensitive` adds a unique index on `lower(email)` that Prisma does not model (`migrate diff` stays empty). Before touching anything the migration looks for rows that differ only in case or surrounding spaces, soft-deleted ones included, and fails listing them:

```text
auth.users has e-mails that differ only in case or surrounding spaces: ana@example.com (Ana@example.com, ana@example.com)
```

Prisma records the failed migration, and until it is marked as rolled back every `migrate deploy` stops with `P3009`. The collision check runs before any change, so the data is untouched. To recover:

1. Merge or rename the listed accounts.
2. Mark the failed attempt as rolled back:
   ```bash
   npx prisma migrate resolve --rolled-back 20261230120000_users_email_case_insensitive
   ```
3. Run `npx prisma migrate deploy` again.

Without collisions it lowercases the stored e-mails, so an account saved as `Ana@Example.com` keeps logging in with any case.

## E2E Testing with Prisma
We use an isolated database environment for E2E tests to avoid corrupting development data.
1. The `.env` variables point tests to a distinct schema or database.
2. We clean the database tables before each test suite runs to guarantee idempotency.
3. Seeding logic can be added in `test/utils/e2e-helper.ts` to pre-populate necessary testing data.
