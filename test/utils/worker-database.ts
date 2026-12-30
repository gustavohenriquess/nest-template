import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

/** Shell variables (e.g. from CI) win over test/.env.e2e. */
export function loadE2EEnv(): void {
  const testEnv = parseEnv(
    readFileSync(join(__dirname, '..', '.env.e2e'), 'utf8'),
  );
  for (const [key, value] of Object.entries(testEnv)) {
    process.env[key] ??= value;
  }
}

/**
 * The migrated database every worker database is cloned from. Kept in its own
 * variable so setup-env.ts can repoint DATABASE_URL more than once per worker.
 */
export function templateDatabaseUrl(): URL {
  process.env.E2E_TEMPLATE_DATABASE_URL ??= process.env.DATABASE_URL;
  return new URL(process.env.E2E_TEMPLATE_DATABASE_URL!);
}

/**
 * global-setup.ts drops and creates databases on this server, and a
 * DATABASE_URL exported in the shell wins over test/.env.e2e. Refuse anything
 * that does not look like a disposable test database before running any SQL.
 */
export function assertSafeTemplateDatabase(template: URL): void {
  const name = template.pathname.slice(1);
  if (!name.endsWith('_test')) {
    throw new Error(
      `e2e refuses DATABASE_URL database "${name}": its name must end with _test`,
    );
  }
  // A URL without an explicit port means the Postgres default, 5432
  const port = template.port || '5432';
  if (port === '5432' && !process.env.CI) {
    throw new Error(
      'e2e refuses DATABASE_URL on port 5432 outside CI: that is the dev database port, use a disposable one (e.g. postgres-test on 5433)',
    );
  }
}

/**
 * One name per run (E2E_RUN_ID, set by global-setup.ts) and per worker, so two
 * runs at the same time never drop each other's databases.
 */
export function workerDatabaseName(template: URL, workerId: string): string {
  const runId = process.env.E2E_RUN_ID;
  if (!runId) {
    throw new Error('E2E_RUN_ID is not set; global-setup.ts must run first');
  }
  return `${template.pathname.slice(1)}_r${runId}_w${workerId}`;
}

/** Same server and credentials, with the database name for one Vitest worker. */
export function workerDatabaseUrl(workerId: string): string {
  const url = templateDatabaseUrl();
  url.pathname = `/${workerDatabaseName(url, workerId)}`;
  return url.toString();
}

/** URL of the maintenance database, used to create and drop the clones. */
export function adminDatabaseUrl(): string {
  const url = templateDatabaseUrl();
  url.pathname = '/postgres';
  return url.toString();
}
