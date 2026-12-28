import type { Config } from 'jest';
import { Client } from 'pg';
import {
  adminDatabaseUrl,
  loadE2EEnv,
  templateDatabaseUrl,
  workerDatabaseName,
} from './utils/worker-database';

/**
 * Gives every Jest worker its own database, cloned from the migrated one in
 * DATABASE_URL, so suites can clean and seed data without touching the
 * suites running in parallel on other workers.
 */
export default async function globalSetup(config: Config): Promise<void> {
  loadE2EEnv();
  const template = templateDatabaseUrl();
  const templateName = template.pathname.slice(1);
  const workers = Math.max(1, Number(config.maxWorkers) || 1);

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
}
