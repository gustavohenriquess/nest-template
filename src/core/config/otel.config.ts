import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Read straight from process.env: tracing and the logger are set up before
// ConfigModule runs. Unset means on only in production.
export const isOtelEnabled = (): boolean => {
  const flag = process.env.OTEL_ENABLED;
  if (flag !== undefined && flag !== '') {
    return flag.toLowerCase() === 'true';
  }
  return process.env.NODE_ENV === 'production';
};

// src/core/config and dist/core/config both sit three levels below the
// package root. npm_package_version only exists under npm run, and the
// production image runs node dist/main
const packageVersion = (
  JSON.parse(
    readFileSync(join(__dirname, '../../../package.json'), 'utf8'),
  ) as { version: string }
).version;

/**
 * service.version and deployment.environment.name, the same for spans and
 * logs. A key set in OTEL_RESOURCE_ATTRIBUTES is left out, so the env value
 * (which both SDKs read) wins in both.
 */
export const otelResourceAttributes = (): Record<string, string> => {
  const fromEnv = (process.env.OTEL_RESOURCE_ATTRIBUTES ?? '')
    .split(',')
    .map((pair) => pair.split('=')[0].trim());
  return Object.fromEntries(
    Object.entries({
      'service.version': packageVersion,
      'deployment.environment.name': process.env.NODE_ENV ?? 'development',
    }).filter(([key]) => !fromEnv.includes(key)),
  );
};
