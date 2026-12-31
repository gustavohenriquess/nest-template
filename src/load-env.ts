import { loadEnvFileIfPresent } from '@/core/bootstrap/load-env-file';

// Loads .env before tracing and the logger read process.env (ConfigModule
// only loads it later). Variables already set in the shell take precedence.
loadEnvFileIfPresent('.env');
