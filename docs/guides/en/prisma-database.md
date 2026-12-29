# Prisma & Database Strategy

This template uses [Prisma ORM](https://www.prisma.io/) as the primary layer to interact with the PostgreSQL database.

## Architecture & Configuration

The core Prisma service is located at `src/core/infrastructure/persistence/prisma/prisma.service.ts`.
This service implements NestJS lifecycle hooks to automatically connect to the database upon startup and gracefully disconnect upon application shutdown.

### 1. Connecting (`OnModuleInit`)
During startup, `$connect()` is executed. If it fails, the application will crash explicitly, preventing a "zombie" API state where the web server is running but the database is unreachable.

### 2. Disconnecting (`OnModuleDestroy`)
When gracefully shutting down (e.g., via SIGTERM), `$disconnect()` ensures all connection pools are properly closed.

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

For production deployment, the CI/CD pipeline or Docker entrypoint should run:
```bash
npx prisma migrate deploy
```

### Migration history reset (single `init`)
The migration history was squashed into one `<timestamp>_init` migration (debt 96). It also renamed `User`, `Role` and `Permission` to `users`, `roles` and `permissions` (snake_case plural, like the other `auth` tables) and turned `login_audits.status` into the `auth."LoginAuditStatus"` enum (it replaces the old `CHECK`). Everything lives in the `auth` schema with foreign keys across modules (users, roles, permissions, sessions, tokens), so it stays one migration instead of one per module.

**Breaking for existing databases:** a database created with the old migrations does not apply the `init`. Recreate it (this deletes its data), then migrate and seed:
```bash
# development database: only if you can lose its data
npx prisma migrate reset   # drops, recreates and applies init
npx prisma db seed
```
`npx prisma migrate resolve --applied <timestamp>_init` alone is **not** enough: it only marks the migration as applied, so the old table names and the text `status` column would stay and the app would fail. To keep data, export it before recreating and import it into the new tables (`User` -> `users`, `Role` -> `roles`, `Permission` -> `permissions`; `status` values are already `SUCCESS`/`FAILED`).

## E2E Testing with Prisma
We use an isolated database environment for E2E tests to avoid corrupting development data.
1. The `.env` variables point tests to a distinct schema or database.
2. We clean the database tables before each test suite runs to guarantee idempotency.
3. Seeding logic can be added in `test/utils/e2e-helper.ts` to pre-populate necessary testing data.
