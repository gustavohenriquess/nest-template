import { z } from 'zod';

// 'true' (any case) is true; anything else, or unset, is false
const booleanFromEnv = () =>
  z
    .preprocess((val) => {
      if (typeof val === 'string') return val.toLowerCase() === 'true';
      return Boolean(val);
    }, z.boolean())
    .default(false);

// Login method flags accept only true or false (any case); unset or empty is
// the default. A typo must fail the boot, not switch a login off silently
const strictBooleanFromEnv = (defaultValue: boolean) =>
  z
    .preprocess(
      (val) =>
        typeof val === 'string' ? val.trim().toLowerCase() || undefined : val,
      z.enum(['true', 'false']).optional(),
    )
    .transform((value) =>
      value === undefined ? defaultValue : value === 'true',
    );

// An empty value (KEY= in .env) counts as unset
const optionalUrlFromEnv = () =>
  z.preprocess((val) => (val === '' ? undefined : val), z.url().optional());

// 'a.com, B.com' -> ['a.com', 'b.com']; unset -> []
const lowerCaseListFromEnv = () =>
  z
    .string()
    .optional()
    .transform((value) =>
      (value ?? '')
        .split(',')
        .map((item) => item.trim().toLowerCase())
        .filter(Boolean),
    );

// Variables each social login needs when its flag is on
const OIDC_REQUIRED_ENV = {
  OIDC_GOOGLE_ENABLED: ['OIDC_GOOGLE_CLIENT_ID', 'OIDC_GOOGLE_CLIENT_SECRET'],
  OIDC_GOOGLE_WORKSPACE_ENABLED: [
    'OIDC_GOOGLE_WORKSPACE_CLIENT_ID',
    'OIDC_GOOGLE_WORKSPACE_CLIENT_SECRET',
    'OIDC_GOOGLE_WORKSPACE_ALLOWED_DOMAINS',
  ],
  OIDC_APPLE_ENABLED: [
    'OIDC_APPLE_CLIENT_ID',
    'OIDC_APPLE_TEAM_ID',
    'OIDC_APPLE_KEY_ID',
    'OIDC_APPLE_PRIVATE_KEY',
  ],
  OIDC_MICROSOFT_ENABLED: [
    'OIDC_MICROSOFT_CLIENT_ID',
    'OIDC_MICROSOFT_CLIENT_SECRET',
    'OIDC_MICROSOFT_TENANT',
  ],
} as const;
const OIDC_SHARED_ENV = [
  'OIDC_CALLBACK_BASE_URL',
  'OIDC_SUCCESS_REDIRECT_URL',
  'OIDC_ERROR_REDIRECT_URL',
] as const;
const MICROSOFT_MULTI_TENANT = new Set(['organizations', 'common']);
const TENANT_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const DURATION_UNIT_MS = {
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
} as const;

// '15m', '7d', '3600s' or '2h' (a positive integer and a unit), parsed to ms
const durationMsFromEnv = (defaultValue: string) =>
  z
    .string()
    .regex(/^[1-9]\d*[smhd]$/, 'Use a positive integer and a unit: 15m, 7d')
    .default(defaultValue)
    .transform(
      (value) =>
        Number(value.slice(0, -1)) *
        DURATION_UNIT_MS[value.slice(-1) as keyof typeof DURATION_UNIT_MS],
    );

// Published in .env.example, test/.env.e2e and CI: anyone can sign a JWT or
// call the protected routes with them, so production refuses them
const PUBLIC_EXAMPLE_SECRETS = new Set([
  'my-super-secret-jwt-key-for-local-dev-123',
  'e2e-secret-key-at-least-thirty-two-bytes',
  'ci-secret-key-at-least-thirty-two-bytes',
  'test-cleanup-api-key-123456',
  'test-health-api-key-123456',
]);
// HS256 key: shorter falls to an offline brute force from any captured JWT
const PRODUCTION_JWT_SECRET_MIN_LENGTH = 32;

/**
 * The production checks (secrets, CORS, seed admin password) also run when
 * NODE_ENV is unset: a deploy outside the Docker image that forgets it must
 * not skip them. Only an explicit development or test turns them off.
 */
export function runsProductionChecks(nodeEnv: string | undefined): boolean {
  return nodeEnv !== 'development' && nodeEnv !== 'test';
}

const envObjectSchema = z.object({
  // Unset means development once validated (see runsProductionChecks)
  NODE_ENV: z.enum(['development', 'production', 'test']).optional(),
  PORT: z.coerce.number().default(3000),

  // CORS Configuration
  ALLOWED_ORIGINS: z.string().default('*'),

  // Express 'trust proxy': unset or 'false' ignores X-Forwarded-For; a number
  // trusts that many hops; any other value is a comma separated list of
  // addresses or subnets (e.g. 'loopback, 10.0.0.0/8'); 'true' trusts any hop
  // and is refused in production
  TRUST_PROXY: z
    .string()
    .trim()
    .default('false')
    .transform((value): boolean | number | string => {
      if (value === '' || value.toLowerCase() === 'false') return false;
      if (value.toLowerCase() === 'true') return true;
      return /^\d+$/.test(value) ? Number(value) : value;
    }),

  // Auth / Security
  JWT_SECRET: z
    .string()
    .min(10, 'JWT secret must be at least 10 characters long'),
  AUTH_ROLES_CLAIM_PATH: z.string().default('roles'),
  AUTH_PERMISSIONS_CLAIM_PATH: z.string().default('permissions'),
  // Access token (JWT) and refresh token / session lifetimes
  AUTH_ACCESS_TOKEN_TTL: durationMsFromEnv('15m'),
  AUTH_REFRESH_TOKEN_TTL: durationMsFromEnv('7d'),
  // Also return and accept the refresh token in the body (clients without
  // cookies). Off: only the HttpOnly cookie carries it
  AUTH_REFRESH_TOKEN_IN_BODY: booleanFromEnv(),
  AUTH_MAX_ACTIVE_SESSIONS: z.coerce.number().int().min(1).default(5),
  // A refresh token rotated less than this many seconds ago is still accepted
  // (parallel tabs) instead of revoking the whole family; 0 turns it off
  AUTH_REFRESH_REUSE_INTERVAL_SECONDS: z.coerce
    .number()
    .int()
    .min(0)
    .max(300)
    .default(20),
  // Login attempts (with IP and User-Agent) older than this are deleted by
  // the auth cleanup job
  LOGIN_AUDIT_RETENTION_DAYS: z.coerce.number().int().positive().default(90),
  // Login methods: each one can be switched off; at least one must stay on
  AUTH_PASSWORD_LOGIN_ENABLED: strictBooleanFromEnv(true),
  OIDC_GOOGLE_ENABLED: strictBooleanFromEnv(false),
  OIDC_GOOGLE_WORKSPACE_ENABLED: strictBooleanFromEnv(false),
  OIDC_APPLE_ENABLED: strictBooleanFromEnv(false),
  OIDC_MICROSOFT_ENABLED: strictBooleanFromEnv(false),
  // Social login (OIDC). The callback is
  // <OIDC_CALLBACK_BASE_URL>/api/v1/auth/oidc/<provider>/callback
  OIDC_CALLBACK_BASE_URL: optionalUrlFromEnv(),
  OIDC_SUCCESS_REDIRECT_URL: optionalUrlFromEnv(),
  OIDC_ERROR_REDIRECT_URL: optionalUrlFromEnv(),
  OIDC_TRANSACTION_TTL: durationMsFromEnv('10m'),
  OIDC_HTTP_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  // Links a first social login to the user with the same verified e-mail
  // (never for Entra ID, whose e-mail claim is not verified)
  OIDC_LINK_BY_EMAIL: strictBooleanFromEnv(true),
  OIDC_GOOGLE_CLIENT_ID: z.string().optional(),
  OIDC_GOOGLE_CLIENT_SECRET: z.string().optional(),
  OIDC_GOOGLE_WORKSPACE_CLIENT_ID: z.string().optional(),
  OIDC_GOOGLE_WORKSPACE_CLIENT_SECRET: z.string().optional(),
  OIDC_GOOGLE_WORKSPACE_ALLOWED_DOMAINS: lowerCaseListFromEnv(),
  OIDC_APPLE_CLIENT_ID: z.string().optional(),
  OIDC_APPLE_TEAM_ID: z.string().optional(),
  OIDC_APPLE_KEY_ID: z.string().optional(),
  // The .p8 key in PEM; a single line with literal \n works too
  OIDC_APPLE_PRIVATE_KEY: z
    .string()
    .optional()
    .transform((value) => value?.replace(/\\n/g, '\n')),
  OIDC_MICROSOFT_CLIENT_ID: z.string().optional(),
  OIDC_MICROSOFT_CLIENT_SECRET: z.string().optional(),
  // A tenant id (single tenant), or organizations / common (multi-tenant)
  OIDC_MICROSOFT_TENANT: z.string().trim().toLowerCase().optional(),
  // Required for multi-tenant: the tenant ids allowed to log in, or *
  OIDC_MICROSOFT_ALLOWED_TENANT_IDS: lowerCaseListFromEnv(),
  CLEANUP_API_KEY: z.string().min(16).optional(),
  HEALTH_API_KEY: z.string().min(16).optional(),
  // GET /health fails when the process goes over these limits (MB)
  HEALTH_MEMORY_HEAP_MB: z.coerce.number().int().positive().default(512),
  HEALTH_MEMORY_RSS_MB: z.coerce.number().int().positive().default(1024),

  // OTEL & Monitoring (Throttler)
  THROTTLE_TTL: z.coerce.number().default(60000), // ms
  THROTTLE_LIMIT: z.coerce.number().default(10),
  THROTTLE_LIMIT_AUTHENTICATED: z.coerce.number().default(500),

  // GCP Configuration (the project id is required only when a GCP flag is on)
  GCP_PRIMARY_PROJECT_ID: z.string().min(1).optional(),
  GCP_PROJECT_A_ID: z.string().optional(),
  GCP_PROJECT_B_ID: z.string().optional(),
  PUBSUB_ENABLED: booleanFromEnv(),
  // Topic the health check reads (never publishes to); unset lists topics
  PUBSUB_HEALTH_TOPIC: z.string().min(1).optional(),
  BIGQUERY_ENABLED: booleanFromEnv(),
  STORAGE_ENABLED: booleanFromEnv(),

  // Database Configuration (read by docker compose; the app uses DATABASE_URL)
  POSTGRES_USER: z.string().optional(),
  POSTGRES_PASSWORD: z.string().optional(),
  POSTGRES_DB: z.string().optional(),

  // Prisma Connection
  DATABASE_URL: z.url(),
  SHADOW_DATABASE_URL: z.url().optional(),
  DATABASE_URL_PRIMARY: z.url().optional(),
  DATABASE_URL_SECONDARY: z.url().optional(),
  // pg pool behind Prisma. Without these a slow or unreachable database, or an
  // exhausted pool, hangs every request with no deadline
  DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),
  // Wait for a free connection (or to open one) before failing the query
  DATABASE_CONNECTION_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(5000),
  // An idle connection is closed after this
  DATABASE_IDLE_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
  // Postgres cancels any statement running longer than this
  DATABASE_STATEMENT_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(15000),

  // OpenTelemetry Configuration
  // Read from process.env by src/core/config/otel.config.ts before this
  // schema runs; unset means on only when NODE_ENV=production
  OTEL_ENABLED: z.preprocess((val) => {
    if (typeof val !== 'string') return val;
    return val === '' ? undefined : val.toLowerCase() === 'true';
  }, z.boolean().optional()),
  OTEL_SERVICE_NAME: z.string().default('nest-template'),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.url().optional(),
  OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: z.url().optional(),
  // Read by logger.config.ts; also bounds how long SIGTERM waits for the
  // last log export when no Collector answers
  OTEL_LOG_EXPORT_TIMEOUT_MS: z.coerce.number().int().positive().default(2000),

  // Collector External Exporters
  JAEGER_URL: z.string().optional(),
  DD_URL: z.string().optional(),
  DD_KEY: z.string().optional(),

  // Redis Cache
  REDIS_HOST: z.string().default('localhost'),
  REDIS_PORT: z.coerce.number().default(6379),
  REDIS_PASSWORD: z.string().optional(),
  CACHE_ENABLED: booleanFromEnv(),
  CACHE_DEFAULT_TTL: z.coerce.number().default(60),
});

export const envSchema = envObjectSchema
  .superRefine((env, ctx) => {
    if (env.AUTH_REFRESH_TOKEN_TTL <= env.AUTH_ACCESS_TOKEN_TTL) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_REFRESH_TOKEN_TTL'],
        message:
          'AUTH_REFRESH_TOKEN_TTL must be longer than AUTH_ACCESS_TOKEN_TTL',
      });
    }
    const gcpEnabled =
      env.PUBSUB_ENABLED || env.BIGQUERY_ENABLED || env.STORAGE_ENABLED;
    if (gcpEnabled && !env.GCP_PRIMARY_PROJECT_ID) {
      ctx.addIssue({
        code: 'custom',
        path: ['GCP_PRIMARY_PROJECT_ID'],
        message:
          'GCP_PRIMARY_PROJECT_ID is required when PUBSUB_ENABLED, BIGQUERY_ENABLED or STORAGE_ENABLED is true',
      });
    }
    refineLoginMethods(env, ctx);
    if (
      runsProductionChecks(env.NODE_ENV) &&
      refineProductionSecrets(env, ctx) &&
      env.NODE_ENV === undefined
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['NODE_ENV'],
        message:
          'NODE_ENV is unset, so the production checks ran; set NODE_ENV=development for a local run',
      });
    }
  })
  .transform((env) => ({ ...env, NODE_ENV: env.NODE_ENV ?? 'development' }));

function refineLoginMethods(
  env: z.infer<typeof envObjectSchema>,
  ctx: z.RefinementCtx,
): void {
  const enabledOidc = (
    Object.keys(OIDC_REQUIRED_ENV) as (keyof typeof OIDC_REQUIRED_ENV)[]
  ).filter((flag) => env[flag]);
  if (!env.AUTH_PASSWORD_LOGIN_ENABLED && enabledOidc.length === 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['AUTH_PASSWORD_LOGIN_ENABLED'],
      message: 'At least one login method must be enabled',
    });
  }
  const required: Array<{ key: string; flag: string }> = enabledOidc.flatMap(
    (flag) => OIDC_REQUIRED_ENV[flag].map((key) => ({ key, flag })),
  );
  if (enabledOidc.length > 0) {
    required.push(
      ...OIDC_SHARED_ENV.map((key) => ({ key, flag: 'a social login' })),
    );
  }
  for (const { key, flag } of required) {
    const value = env[key as keyof typeof env] as string | string[] | undefined;
    if (!value?.length) {
      ctx.addIssue({
        code: 'custom',
        path: [key],
        message: `${key} is required when ${flag} is enabled`,
      });
    }
  }
  // The single-use state of a social login lives in Redis; production must
  // not fail open on a replayed callback (development only warns, at boot)
  if (
    enabledOidc.length > 0 &&
    !env.CACHE_ENABLED &&
    runsProductionChecks(env.NODE_ENV)
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['CACHE_ENABLED'],
      message:
        'In production CACHE_ENABLED must be true when a social login is enabled: Redis records each login state as used',
    });
  }
  if (!env.OIDC_MICROSOFT_ENABLED) return;
  const tenant = env.OIDC_MICROSOFT_TENANT;
  if (
    tenant &&
    !TENANT_ID.test(tenant) &&
    !MICROSOFT_MULTI_TENANT.has(tenant)
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['OIDC_MICROSOFT_TENANT'],
      message:
        tenant === 'consumers'
          ? 'Personal Microsoft accounts (consumers) are not supported; use a tenant id, organizations or common'
          : 'OIDC_MICROSOFT_TENANT must be a tenant id (GUID), organizations or common',
    });
  }
  if (
    MICROSOFT_MULTI_TENANT.has(env.OIDC_MICROSOFT_TENANT ?? '') &&
    env.OIDC_MICROSOFT_ALLOWED_TENANT_IDS.length === 0
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['OIDC_MICROSOFT_ALLOWED_TENANT_IDS'],
      message:
        'OIDC_MICROSOFT_ALLOWED_TENANT_IDS is required for a multi-tenant OIDC_MICROSOFT_TENANT; use * to allow any tenant',
    });
  }
}

// Returns whether it found a problem
function refineProductionSecrets(
  env: z.infer<typeof envObjectSchema>,
  ctx: z.RefinementCtx,
): boolean {
  const problems: Array<{ path: string; message: string }> = [];
  if (
    // Blank characters add no entropy
    env.JWT_SECRET.trim().length < PRODUCTION_JWT_SECRET_MIN_LENGTH ||
    PUBLIC_EXAMPLE_SECRETS.has(env.JWT_SECRET)
  ) {
    problems.push({
      path: 'JWT_SECRET',
      message: `In production JWT_SECRET must have at least ${PRODUCTION_JWT_SECRET_MIN_LENGTH} non-blank characters and not be an example value`,
    });
  }
  for (const key of ['CLEANUP_API_KEY', 'HEALTH_API_KEY'] as const) {
    const value = env[key];
    if (value && PUBLIC_EXAMPLE_SECRETS.has(value)) {
      problems.push({
        path: key,
        message: `In production ${key} must not be an example value`,
      });
    }
  }
  // corsOptions reads '*' or empty as any origin; empty items (a trailing
  // comma) are ignored
  const origins = env.ALLOWED_ORIGINS.split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (origins.length === 0 || origins.includes('*')) {
    problems.push({
      path: 'ALLOWED_ORIGINS',
      message:
        "In production ALLOWED_ORIGINS must list the allowed origins; '*' lets any site call the API",
    });
  }
  // Any client could then forge X-Forwarded-For: its own rate-limit bucket on
  // every login and a fake IP in login_audits
  if (env.TRUST_PROXY === true) {
    problems.push({
      path: 'TRUST_PROXY',
      message:
        "In production TRUST_PROXY must not be 'true'; set the number of proxy hops or a list of trusted addresses or subnets",
    });
  }
  for (const { path, message } of problems) {
    ctx.addIssue({ code: 'custom', path: [path], message });
  }
  return problems.length > 0;
}

export type Env = z.infer<typeof envSchema>;

export function validate(config: Record<string, unknown>) {
  const result = envSchema.safeParse(config);

  if (!result.success) {
    throw new Error(
      'Invalid environment variables:\n' + z.prettifyError(result.error),
    );
  }

  return result.data;
}
