import { loadE2EEnv, workerDatabaseUrl } from './utils/worker-database';

loadE2EEnv();
// Each worker talks to its own clone created by global-setup.ts
// VITEST_POOL_ID runs 1..maxWorkers and is reused as a worker picks up the
// next file, so no two files share a clone at the same time
process.env.DATABASE_URL = workerDatabaseUrl(process.env.VITEST_POOL_ID ?? '1');
