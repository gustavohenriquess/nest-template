import { Client } from 'pg';
import type { TestProject } from 'vitest/node';
import globalTeardown from './global-teardown';
import {
  adminDatabaseUrl,
  assertSafeTemplateDatabase,
  loadE2EEnv,
  templateDatabaseUrl,
  workerDatabaseName,
} from './utils/worker-database';

/**
 * Gives every Vitest worker its own database, cloned from the migrated one in
 * DATABASE_URL, so suites can clean and seed data without touching the
 * suites running in parallel on other workers. Returns the teardown, which
 * drops the clones.
 */
export default async function globalSetup(
  project: TestProject,
): Promise<() => Promise<void>> {
  loadE2EEnv();
  const template = templateDatabaseUrl();
  assertSafeTemplateDatabase(template);
  // Workers are spawned after this and inherit it
  process.env.E2E_RUN_ID = String(process.pid);
  const templateName = template.pathname.slice(1);
  const workers = Math.max(1, Number(project.config.maxWorkers) || 1);

  const client = new Client({ connectionString: adminDatabaseUrl() });
  await client.connect();
  try {
    for (let id = 1; id <= workers; id++) {
      const name = workerDatabaseName(template, String(id));
      await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      await client.query(
        `CREATE DATABASE "${name}" TEMPLATE "${templateName}"`,
      );
    }
  } finally {
    await client.end();
  }
  process.env.E2E_WORKER_DATABASES = String(workers);
  return globalTeardown;
}
