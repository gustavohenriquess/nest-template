import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

// Loads the e2e environment without overriding variables already set (e.g. in CI)
const testEnv = parseEnv(readFileSync(join(__dirname, '.env.e2e'), 'utf8'));
for (const [key, value] of Object.entries(testEnv)) {
  process.env[key] ??= value;
}
