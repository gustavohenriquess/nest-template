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

export function workerDatabaseName(template: URL, workerId: string): string {
  return `${template.pathname.slice(1)}_w${workerId}`;
}

/** Same server and credentials, with the database name for one Jest worker. */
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
