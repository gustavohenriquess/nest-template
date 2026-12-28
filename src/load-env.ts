import { existsSync } from 'node:fs';

// Loads .env before tracing and the logger read process.env (ConfigModule
// only loads it later). Variables already set in the shell take precedence.
if (existsSync('.env')) {
  process.loadEnvFile('.env');
}
