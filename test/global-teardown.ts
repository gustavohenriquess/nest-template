import { Client } from 'pg';
import {
  adminDatabaseUrl,
  templateDatabaseUrl,
  workerDatabaseName,
} from './utils/worker-database';

export default async function globalTeardown(): Promise<void> {
  const template = templateDatabaseUrl();
  const workers = Number(process.env.E2E_WORKER_DATABASES ?? 0);

  const client = new Client({ connectionString: adminDatabaseUrl() });
  await client.connect();
  try {
    for (let id = 1; id <= workers; id++) {
      const name = workerDatabaseName(template, String(id));
      await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    }
  } finally {
    await client.end();
  }
}
