import { loadE2EEnv, workerDatabaseUrl } from './utils/worker-database';

loadE2EEnv();
// Each worker talks to its own clone created by global-setup.ts
process.env.DATABASE_URL = workerDatabaseUrl(process.env.JEST_WORKER_ID ?? '1');
