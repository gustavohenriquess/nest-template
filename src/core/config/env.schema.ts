import { z } from 'zod';

export const envSchema = z.object({
  PORT: z.coerce.number().default(3000),

  // CORS Configuration
  ALLOWED_ORIGINS: z.string().default('*'),

  // Auth / Security
  JWT_SECRET: z
    .string()
    .min(10, 'JWT secret must be at least 10 characters long'),
  AUTH_ROLES_CLAIM_PATH: z.string().default('roles'),
  AUTH_PERMISSIONS_CLAIM_PATH: z.string().default('permissions'),
  AUTH_MAX_ACTIVE_SESSIONS: z.coerce.number().int().min(1).default(5),
  // A refresh token rotated less than this many seconds ago is still accepted
  // (parallel tabs) instead of revoking the whole family; 0 turns it off
  AUTH_REFRESH_REUSE_INTERVAL_SECONDS: z.coerce
    .number()
    .int()
    .min(0)
    .max(300)
    .default(20),
  CLEANUP_API_KEY: z.string().min(16).optional(),
  HEALTH_API_KEY: z.string().min(16).optional(),
  // GET /health fails when the process goes over these limits (MB)
  HEALTH_MEMORY_HEAP_MB: z.coerce.number().int().positive().default(512),
  HEALTH_MEMORY_RSS_MB: z.coerce.number().int().positive().default(1024),

  // OTEL & Monitoring (Throttler)
  THROTTLE_TTL: z.coerce.number().default(60000), // ms
  THROTTLE_LIMIT: z.coerce.number().default(10),
  THROTTLE_LIMIT_AUTHENTICATED: z.coerce.number().default(500),

  // GCP Configuration
  GCP_PRIMARY_PROJECT_ID: z.string(),
  GCP_PROJECT_A_ID: z.string().optional(),
  GCP_PROJECT_B_ID: z.string().optional(),
  PUBSUB_ENABLED: z
    .preprocess((val) => {
      if (typeof val === 'string') return val.toLowerCase() === 'true';
      return Boolean(val);
    }, z.boolean())
    .default(false),
  BIGQUERY_ENABLED: z
    .preprocess((val) => {
      if (typeof val === 'string') return val.toLowerCase() === 'true';
      return Boolean(val);
    }, z.boolean())
    .default(false),
  STORAGE_ENABLED: z
    .preprocess((val) => {
      if (typeof val === 'string') return val.toLowerCase() === 'true';
      return Boolean(val);
    }, z.boolean())
    .default(false),

  // Database Configuration
  POSTGRES_USER: z.string(),
  POSTGRES_PASSWORD: z.string(),
  POSTGRES_DB: z.string(),

  // Prisma Connection
  DATABASE_URL: z.string().url(),
  SHADOW_DATABASE_URL: z.string().url().optional(),
  DATABASE_URL_PRIMARY: z.string().url().optional(),
  DATABASE_URL_SECONDARY: z.string().url().optional(),

  // OpenTelemetry Configuration
  // Read from process.env by src/core/config/otel.config.ts before this
  // schema runs; unset means on only when NODE_ENV=production
  OTEL_ENABLED: z.preprocess((val) => {
    if (typeof val !== 'string') return val;
    return val === '' ? undefined : val.toLowerCase() === 'true';
  }, z.boolean().optional()),
  OTEL_SERVICE_NAME: z.string().default('nest-template'),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().url().optional(),

  // Collector External Exporters
  JAEGER_URL: z.string().optional(),
  DD_URL: z.string().optional(),
  DD_KEY: z.string().optional(),

  // Redis Cache
  REDIS_HOST: z.string().default('localhost'),
  REDIS_PORT: z.coerce.number().default(6379),
  REDIS_PASSWORD: z.string().optional(),
  CACHE_ENABLED: z
    .preprocess((val) => {
      if (typeof val === 'string') return val.toLowerCase() === 'true';
      return Boolean(val);
    }, z.boolean())
    .default(false),
  CACHE_DEFAULT_TTL: z.coerce.number().default(60),
});

export type Env = z.infer<typeof envSchema>;

export function validate(config: Record<string, unknown>) {
  const result = envSchema.safeParse(config);

  if (!result.success) {
    throw new Error(
      'Invalid environment variables: ' + JSON.stringify(result.error.format()),
    );
    // Keep only detailed validation error above
  }

  return result.data;
}
