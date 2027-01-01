import { validate } from './env.schema';

describe('envSchema', () => {
  const validConfig = {
    // Unset NODE_ENV runs the production checks (see 'in production')
    NODE_ENV: 'development',
    PORT: '3000',
    GCP_PRIMARY_PROJECT_ID: 'test-project',
    POSTGRES_USER: 'test-user',
    POSTGRES_PASSWORD: 'test-password',
    POSTGRES_DB: 'test-db',
    DATABASE_URL: 'postgresql://localhost:5432/test-db',
    JWT_SECRET: 'test-secret-key-that-is-long-enough',
  };

  it('should validate a correct config', () => {
    const result = validate(validConfig);
    expect(result).toMatchObject({
      PORT: 3000,
      GCP_PRIMARY_PROJECT_ID: 'test-project',
    });
  });

  it('should validate CLEANUP_API_KEY when provided and reject too-short keys', () => {
    const validWithKey = validate({
      ...validConfig,
      CLEANUP_API_KEY: 'super-secret-cleanup-key',
    });
    expect(validWithKey.CLEANUP_API_KEY).toBe('super-secret-cleanup-key');

    expect(() =>
      validate({
        ...validConfig,
        CLEANUP_API_KEY: 'short-key',
      }),
    ).toThrow('Invalid environment variables');
  });

  it('should use default values', () => {
    const configWithoutPort = { ...validConfig } as Record<string, unknown>;
    delete configWithoutPort.PORT;

    const result = validate(configWithoutPort);
    expect(result.PORT).toBe(3000);
    expect(result.OTEL_SERVICE_NAME).toBe('nest-template');
    expect(result.AUTH_MAX_ACTIVE_SESSIONS).toBe(5);
    expect(result.OTEL_LOG_EXPORT_TIMEOUT_MS).toBe(2000);
    expect(result.LOGIN_AUDIT_RETENTION_DAYS).toBe(90);
    expect(result.DATABASE_POOL_MAX).toBe(10);
    expect(result.DATABASE_CONNECTION_TIMEOUT_MS).toBe(5000);
    expect(result.DATABASE_IDLE_TIMEOUT_MS).toBe(10000);
    expect(result.DATABASE_STATEMENT_TIMEOUT_MS).toBe(15000);
  });

  it.each([
    'DATABASE_POOL_MAX',
    'DATABASE_CONNECTION_TIMEOUT_MS',
    'DATABASE_IDLE_TIMEOUT_MS',
    'DATABASE_STATEMENT_TIMEOUT_MS',
  ] as const)('should coerce %s and reject 0 (no limit)', (key) => {
    expect(validate({ ...validConfig, [key]: '25' })[key]).toBe(25);
    expect(() => validate({ ...validConfig, [key]: '0' })).toThrow(
      'Invalid environment variables',
    );
  });

  it('should default the password policy to NIST lengths and the breach check on, failing open', () => {
    expect(validate(validConfig)).toMatchObject({
      PASSWORD_MIN_LENGTH: 8,
      PASSWORD_MAX_LENGTH: 64,
      PASSWORD_BREACH_CHECK_ENABLED: true,
      PASSWORD_BREACH_CHECK_FAIL_OPEN: true,
      PASSWORD_BREACH_CHECK_TIMEOUT_MS: 1500,
    });
    expect(
      validate({
        ...validConfig,
        PASSWORD_MIN_LENGTH: '15',
        PASSWORD_MAX_LENGTH: '128',
        PASSWORD_BREACH_CHECK_ENABLED: 'false',
        PASSWORD_BREACH_CHECK_FAIL_OPEN: 'false',
        PASSWORD_BREACH_CHECK_TIMEOUT_MS: '500',
      }),
    ).toMatchObject({
      PASSWORD_MIN_LENGTH: 15,
      PASSWORD_MAX_LENGTH: 128,
      PASSWORD_BREACH_CHECK_ENABLED: false,
      PASSWORD_BREACH_CHECK_FAIL_OPEN: false,
      PASSWORD_BREACH_CHECK_TIMEOUT_MS: 500,
    });
  });

  it.each([
    [{ PASSWORD_MIN_LENGTH: '7' }],
    [{ PASSWORD_MIN_LENGTH: '65' }],
    [{ PASSWORD_MAX_LENGTH: '1025' }],
    [{ PASSWORD_MIN_LENGTH: '20', PASSWORD_MAX_LENGTH: '19' }],
    [{ PASSWORD_BREACH_CHECK_TIMEOUT_MS: '0' }],
  ])('should reject the password policy env %o', (env) => {
    expect(() => validate({ ...validConfig, ...env })).toThrow(
      'Invalid environment variables',
    );
  });

  it('should coerce LOGIN_AUDIT_RETENTION_DAYS and reject non-positive values', () => {
    expect(
      validate({ ...validConfig, LOGIN_AUDIT_RETENTION_DAYS: '30' })
        .LOGIN_AUDIT_RETENTION_DAYS,
    ).toBe(30);
    expect(() =>
      validate({ ...validConfig, LOGIN_AUDIT_RETENTION_DAYS: '0' }),
    ).toThrow('Invalid environment variables');
  });

  it('should coerce OTEL_LOG_EXPORT_TIMEOUT_MS and reject non-positive values', () => {
    expect(
      validate({ ...validConfig, OTEL_LOG_EXPORT_TIMEOUT_MS: '7000' })
        .OTEL_LOG_EXPORT_TIMEOUT_MS,
    ).toBe(7000);
    expect(() =>
      validate({ ...validConfig, OTEL_LOG_EXPORT_TIMEOUT_MS: '0' }),
    ).toThrow('Invalid environment variables');
  });

  it('should validate AUTH_MAX_ACTIVE_SESSIONS coercion and reject invalid bounds', () => {
    const result = validate({
      ...validConfig,
      AUTH_MAX_ACTIVE_SESSIONS: '3',
    });
    expect(result.AUTH_MAX_ACTIVE_SESSIONS).toBe(3);

    expect(() =>
      validate({
        ...validConfig,
        AUTH_MAX_ACTIVE_SESSIONS: '0',
      }),
    ).toThrow('Invalid environment variables');

    expect(() =>
      validate({
        ...validConfig,
        AUTH_MAX_ACTIVE_SESSIONS: '-1',
      }),
    ).toThrow('Invalid environment variables');

    expect(() =>
      validate({
        ...validConfig,
        AUTH_MAX_ACTIVE_SESSIONS: '1.5',
      }),
    ).toThrow('Invalid environment variables');
  });

  it('should parse the auth token TTLs to ms, defaulting to 15m and 7d', () => {
    const defaults = validate(validConfig);
    expect(defaults.AUTH_ACCESS_TOKEN_TTL).toBe(15 * 60 * 1000);
    expect(defaults.AUTH_REFRESH_TOKEN_TTL).toBe(7 * 24 * 60 * 60 * 1000);

    const custom = validate({
      ...validConfig,
      AUTH_ACCESS_TOKEN_TTL: '90s',
      AUTH_REFRESH_TOKEN_TTL: '12h',
    });
    expect(custom.AUTH_ACCESS_TOKEN_TTL).toBe(90 * 1000);
    expect(custom.AUTH_REFRESH_TOKEN_TTL).toBe(12 * 60 * 60 * 1000);
  });

  it.each(['15', '0m', '-5m', '1.5h', '10w', ''])(
    'should reject the auth token TTL %p',
    (value) => {
      expect(() =>
        validate({ ...validConfig, AUTH_ACCESS_TOKEN_TTL: value }),
      ).toThrow('Invalid environment variables');
    },
  );

  it('should default the login lockout to 5 attempts in 15m, locking 1m up to 15m', () => {
    const defaults = validate(validConfig);
    expect(defaults.AUTH_LOCKOUT_MAX_ATTEMPTS).toBe(5);
    expect(defaults.AUTH_LOCKOUT_WINDOW).toBe(15 * 60 * 1000);
    expect(defaults.AUTH_LOCKOUT_BASE_DURATION).toBe(60 * 1000);
    expect(defaults.AUTH_LOCKOUT_MAX_DURATION).toBe(15 * 60 * 1000);

    const custom = validate({
      ...validConfig,
      AUTH_LOCKOUT_MAX_ATTEMPTS: '3',
      AUTH_LOCKOUT_WINDOW: '1h',
      AUTH_LOCKOUT_BASE_DURATION: '30s',
      AUTH_LOCKOUT_MAX_DURATION: '30s',
    });
    expect(custom.AUTH_LOCKOUT_MAX_ATTEMPTS).toBe(3);
    expect(custom.AUTH_LOCKOUT_WINDOW).toBe(60 * 60 * 1000);
    expect(custom.AUTH_LOCKOUT_BASE_DURATION).toBe(30 * 1000);
    expect(custom.AUTH_LOCKOUT_MAX_DURATION).toBe(30 * 1000);
  });

  it.each(['0', '-1', '1.5'])(
    'should reject AUTH_LOCKOUT_MAX_ATTEMPTS %p',
    (value) => {
      expect(() =>
        validate({ ...validConfig, AUTH_LOCKOUT_MAX_ATTEMPTS: value }),
      ).toThrow('Invalid environment variables');
    },
  );

  it('should default AUTH_LOGIN_REJECT_DELAY_MS to 12 and accept 0', () => {
    expect(validate(validConfig).AUTH_LOGIN_REJECT_DELAY_MS).toBe(12);
    expect(
      validate({ ...validConfig, AUTH_LOGIN_REJECT_DELAY_MS: '0' })
        .AUTH_LOGIN_REJECT_DELAY_MS,
    ).toBe(0);
  });

  it.each(['-1', '1.5', 'abc'])(
    'should reject AUTH_LOGIN_REJECT_DELAY_MS %p',
    (value) => {
      expect(() =>
        validate({ ...validConfig, AUTH_LOGIN_REJECT_DELAY_MS: value }),
      ).toThrow('Invalid environment variables');
    },
  );

  it('should reject a lockout max duration shorter than the base one', () => {
    expect(() =>
      validate({
        ...validConfig,
        AUTH_LOCKOUT_BASE_DURATION: '10m',
        AUTH_LOCKOUT_MAX_DURATION: '5m',
      }),
    ).toThrow(
      'AUTH_LOCKOUT_MAX_DURATION must not be shorter than AUTH_LOCKOUT_BASE_DURATION',
    );
  });

  it('should reject a refresh token TTL that does not outlive the access token', () => {
    expect(() =>
      validate({
        ...validConfig,
        AUTH_ACCESS_TOKEN_TTL: '1h',
        AUTH_REFRESH_TOKEN_TTL: '60m',
      }),
    ).toThrow(
      'AUTH_REFRESH_TOKEN_TTL must be longer than AUTH_ACCESS_TOKEN_TTL',
    );
  });

  it('should default the account e-mail settings', () => {
    expect(validate(validConfig)).toMatchObject({
      AUTH_PASSWORD_RESET_TOKEN_TTL: 30 * 60 * 1000,
      AUTH_EMAIL_VERIFICATION_TOKEN_TTL: 12 * 60 * 60 * 1000,
      AUTH_PASSWORD_RESET_URL: 'http://localhost:3000/reset-password',
      AUTH_EMAIL_VERIFICATION_URL: 'http://localhost:3000/verify-email',
      AUTH_REQUIRE_VERIFIED_EMAIL: false,
      MAIL_DRIVER: 'log',
      MAIL_FROM: 'no-reply@localhost',
    });
  });

  it('should require RESEND_API_KEY only when MAIL_DRIVER=resend', () => {
    expect(() => validate({ ...validConfig, MAIL_DRIVER: 'resend' })).toThrow(
      'RESEND_API_KEY is required when MAIL_DRIVER=resend',
    );
    expect(
      validate({
        ...validConfig,
        MAIL_DRIVER: 'resend',
        RESEND_API_KEY: 're_test',
      }).MAIL_DRIVER,
    ).toBe('resend');
    expect(() => validate({ ...validConfig, MAIL_DRIVER: 'smtp' })).toThrow(
      'Invalid environment variables',
    );
  });

  it('should keep AUTH_REFRESH_TOKEN_IN_BODY off by default and for the string "false"', () => {
    expect(validate(validConfig).AUTH_REFRESH_TOKEN_IN_BODY).toBe(false);
    expect(
      validate({ ...validConfig, AUTH_REFRESH_TOKEN_IN_BODY: 'false' })
        .AUTH_REFRESH_TOKEN_IN_BODY,
    ).toBe(false);
    expect(
      validate({ ...validConfig, AUTH_REFRESH_TOKEN_IN_BODY: 'true' })
        .AUTH_REFRESH_TOKEN_IN_BODY,
    ).toBe(true);
  });

  it('should default argon2 to the OWASP minimum and leave the limits to the hasher', () => {
    const env = validate(validConfig);
    expect(env).toMatchObject({
      ARGON2_MEMORY_KIB: 19456,
      ARGON2_TIME_COST: 2,
      ARGON2_PARALLELISM: 1,
    });
    expect(env.ARGON2_MAX_CONCURRENCY).toBeUndefined();
    expect(env.ARGON2_MAX_QUEUE).toBeUndefined();
    expect(
      validate({
        ...validConfig,
        ARGON2_MAX_CONCURRENCY: '3',
        ARGON2_MAX_QUEUE: '0',
      }),
    ).toMatchObject({ ARGON2_MAX_CONCURRENCY: 3, ARGON2_MAX_QUEUE: 0 });
    expect(() =>
      validate({ ...validConfig, ARGON2_MAX_CONCURRENCY: '0' }),
    ).toThrow('Invalid environment variables');
  });

  it.each([
    ['ARGON2_MEMORY_KIB', '19455'],
    ['ARGON2_TIME_COST', '1'],
  ])('should refuse %s=%s, below the OWASP minimum', (key, value) => {
    expect(() => validate({ ...validConfig, [key]: value })).toThrow(
      'Invalid environment variables',
    );
    expect(
      validate({
        ...validConfig,
        ARGON2_MEMORY_KIB: '65536',
        ARGON2_TIME_COST: '3',
      }),
    ).toMatchObject({ ARGON2_MEMORY_KIB: 65536, ARGON2_TIME_COST: 3 });
  });

  it('should throw error on missing required fields', () => {
    const invalidEnv = {};
    expect(() => validate(invalidEnv)).toThrow('Invalid environment variables');
  });

  it('should throw error on invalid URLs', () => {
    const invalidEnv = {
      NODE_ENV: 'development',
      PORT: '3000',
      DATABASE_URL: 'not-a-url',
    };
    expect(() => validate(invalidEnv)).toThrow('Invalid environment variables');
  });

  it('should coerce string port to number', () => {
    const result = validate({
      ...validConfig,
      PORT: '5000',
    });
    expect(result.PORT).toBe(5000);
  });

  it('should parse boolean preprocess fields from strings and booleans', () => {
    // Test case 1: all as strings
    const configWithStrings = {
      ...validConfig,
      PUBSUB_ENABLED: 'true',
      BIGQUERY_ENABLED: 'false',
      STORAGE_ENABLED: 'true',
      CACHE_ENABLED: 'false',
    };
    const result1 = validate(configWithStrings);
    expect(result1.PUBSUB_ENABLED).toBe(true);
    expect(result1.BIGQUERY_ENABLED).toBe(false);
    expect(result1.STORAGE_ENABLED).toBe(true);
    expect(result1.CACHE_ENABLED).toBe(false);

    // Test case 2: all as real booleans
    const configWithBooleans = {
      ...validConfig,
      PUBSUB_ENABLED: true,
      BIGQUERY_ENABLED: false,
      STORAGE_ENABLED: true,
      CACHE_ENABLED: false,
    };
    const result2 = validate(configWithBooleans);
    expect(result2.PUBSUB_ENABLED).toBe(true);
    expect(result2.BIGQUERY_ENABLED).toBe(false);
    expect(result2.STORAGE_ENABLED).toBe(true);
    expect(result2.CACHE_ENABLED).toBe(false);
  });

  it('should keep OTEL_ENABLED unset when missing or empty and parse it otherwise', () => {
    expect(validate(validConfig).OTEL_ENABLED).toBeUndefined();
    expect(validate({ ...validConfig, OTEL_ENABLED: '' }).OTEL_ENABLED).toBe(
      undefined,
    );
    expect(
      validate({ ...validConfig, OTEL_ENABLED: 'TRUE' }).OTEL_ENABLED,
    ).toBe(true);
    expect(validate({ ...validConfig, OTEL_ENABLED: 'no' }).OTEL_ENABLED).toBe(
      false,
    );
    expect(validate({ ...validConfig, OTEL_ENABLED: false }).OTEL_ENABLED).toBe(
      false,
    );
  });

  it('should not require POSTGRES_* or GCP_PRIMARY_PROJECT_ID when GCP is off', () => {
    const result = validate({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://localhost:5432/test-db',
      JWT_SECRET: 'test-secret-key-that-is-long-enough',
    });
    expect(result.GCP_PRIMARY_PROJECT_ID).toBeUndefined();
    expect(result.NODE_ENV).toBe('development');
  });

  it('should require GCP_PRIMARY_PROJECT_ID when a GCP flag is on', () => {
    const withoutProject: Record<string, unknown> = { ...validConfig };
    delete withoutProject.GCP_PRIMARY_PROJECT_ID;
    expect(() =>
      validate({ ...withoutProject, PUBSUB_ENABLED: 'true' }),
    ).toThrow('GCP_PRIMARY_PROJECT_ID is required');
    expect(
      validate({ ...validConfig, BIGQUERY_ENABLED: 'true' }).BIGQUERY_ENABLED,
    ).toBe(true);
  });

  it('should reject an unknown NODE_ENV', () => {
    expect(() => validate({ ...validConfig, NODE_ENV: 'staging' })).toThrow(
      'Invalid environment variables',
    );
  });

  it.each([
    [undefined, false],
    ['', false],
    ['false', false],
    ['FALSE', false],
    ['true', true],
    ['1', 1],
    [' 2 ', 2],
    ['loopback, 10.0.0.0/8', 'loopback, 10.0.0.0/8'],
  ])('should parse TRUST_PROXY %p as %p', (value, expected) => {
    expect(validate({ ...validConfig, TRUST_PROXY: value }).TRUST_PROXY).toBe(
      expected,
    );
  });

  describe('login methods', () => {
    const oidcBase = {
      OIDC_CALLBACK_BASE_URL: 'https://api.example.com',
      OIDC_SUCCESS_REDIRECT_URL: 'https://app.example.com/ok',
      OIDC_ERROR_REDIRECT_URL: 'https://app.example.com/login',
    };
    const google = {
      ...oidcBase,
      OIDC_GOOGLE_ENABLED: 'true',
      OIDC_GOOGLE_CLIENT_ID: 'id',
      OIDC_GOOGLE_CLIENT_SECRET: 'secret',
    };

    it('should turn the password login on and the social logins off by default', () => {
      const env = validate(validConfig);
      expect(env.AUTH_PASSWORD_LOGIN_ENABLED).toBe(true);
      expect(env.OIDC_GOOGLE_ENABLED).toBe(false);
      expect(env.OIDC_GOOGLE_WORKSPACE_ENABLED).toBe(false);
      expect(env.OIDC_APPLE_ENABLED).toBe(false);
      expect(env.OIDC_MICROSOFT_ENABLED).toBe(false);
      expect(env.OIDC_LINK_BY_EMAIL).toBe(true);
      expect(env.OIDC_TRANSACTION_TTL).toBe(10 * 60 * 1000);
      expect(env.OIDC_HTTP_TIMEOUT_MS).toBe(5000);
      expect(env.OIDC_GOOGLE_WORKSPACE_ALLOWED_DOMAINS).toEqual([]);
    });

    it('should read the empty values of .env.example as unset', () => {
      const env = validate({
        ...validConfig,
        OIDC_CALLBACK_BASE_URL: '',
        OIDC_SUCCESS_REDIRECT_URL: '',
        OIDC_ERROR_REDIRECT_URL: '',
        OIDC_GOOGLE_CLIENT_ID: '',
      });
      expect(env.OIDC_CALLBACK_BASE_URL).toBeUndefined();
    });

    it('should read the flags as true or false in any case, empty as the default', () => {
      const env = validate({
        ...validConfig,
        ...google,
        AUTH_PASSWORD_LOGIN_ENABLED: ' FALSE ',
        OIDC_GOOGLE_ENABLED: 'True',
        OIDC_APPLE_ENABLED: '',
      });
      expect(env.AUTH_PASSWORD_LOGIN_ENABLED).toBe(false);
      expect(env.OIDC_GOOGLE_ENABLED).toBe(true);
      expect(env.OIDC_APPLE_ENABLED).toBe(false);
    });

    it('should refuse a flag that is not true or false', () => {
      expect(() =>
        validate({ ...validConfig, AUTH_PASSWORD_LOGIN_ENABLED: 'ture' }),
      ).toThrow(/AUTH_PASSWORD_LOGIN_ENABLED/);
      expect(() =>
        validate({ ...validConfig, OIDC_GOOGLE_ENABLED: true }),
      ).toThrow(/OIDC_GOOGLE_ENABLED/);
    });

    it('should refuse to boot with every login method off', () => {
      expect(() =>
        validate({ ...validConfig, AUTH_PASSWORD_LOGIN_ENABLED: 'false' }),
      ).toThrow('At least one login method must be enabled');
    });

    it('should boot with only a social login on', () => {
      const env = validate({
        ...validConfig,
        ...google,
        AUTH_PASSWORD_LOGIN_ENABLED: 'false',
      });
      expect(env.OIDC_GOOGLE_CLIENT_ID).toBe('id');
    });

    it('should require the variables of each enabled provider and the shared ones', () => {
      expect(() =>
        validate({ ...validConfig, OIDC_GOOGLE_ENABLED: 'true' }),
      ).toThrow(
        /OIDC_GOOGLE_CLIENT_ID is required when OIDC_GOOGLE_ENABLED is enabled[\s\S]*OIDC_CALLBACK_BASE_URL is required when a social login is enabled/,
      );
      expect(() =>
        validate({
          ...validConfig,
          ...oidcBase,
          OIDC_GOOGLE_WORKSPACE_ENABLED: 'true',
          OIDC_GOOGLE_WORKSPACE_CLIENT_ID: 'id',
          OIDC_GOOGLE_WORKSPACE_CLIENT_SECRET: 'secret',
          OIDC_GOOGLE_WORKSPACE_ALLOWED_DOMAINS: ' , ',
        }),
      ).toThrow('OIDC_GOOGLE_WORKSPACE_ALLOWED_DOMAINS is required');
      expect(() =>
        validate({ ...validConfig, ...oidcBase, OIDC_APPLE_ENABLED: 'true' }),
      ).toThrow('OIDC_APPLE_PRIVATE_KEY is required');
    });

    it('should parse the Workspace domains and the Apple key with escaped new lines', () => {
      const env = validate({
        ...validConfig,
        ...oidcBase,
        OIDC_GOOGLE_WORKSPACE_ENABLED: 'true',
        OIDC_GOOGLE_WORKSPACE_CLIENT_ID: 'id',
        OIDC_GOOGLE_WORKSPACE_CLIENT_SECRET: 'secret',
        OIDC_GOOGLE_WORKSPACE_ALLOWED_DOMAINS: 'Acme.com, b.io,',
        OIDC_APPLE_ENABLED: 'true',
        OIDC_APPLE_CLIENT_ID: 'com.acme.web',
        OIDC_APPLE_TEAM_ID: 'TEAM',
        OIDC_APPLE_KEY_ID: 'KEY',
        OIDC_APPLE_PRIVATE_KEY: 'line1\\nline2',
      });
      expect(env.OIDC_GOOGLE_WORKSPACE_ALLOWED_DOMAINS).toEqual([
        'acme.com',
        'b.io',
      ]);
      expect(env.OIDC_APPLE_PRIVATE_KEY).toBe('line1\nline2');
    });

    describe('Microsoft Entra ID', () => {
      const microsoft = {
        ...validConfig,
        ...oidcBase,
        OIDC_MICROSOFT_ENABLED: 'true',
        OIDC_MICROSOFT_CLIENT_ID: 'id',
        OIDC_MICROSOFT_CLIENT_SECRET: 'secret',
      };

      it('should accept a single tenant id without an allow list', () => {
        const env = validate({
          ...microsoft,
          OIDC_MICROSOFT_TENANT: ' 11111111-AAAA-1111-1111-111111111111 ',
        });
        expect(env.OIDC_MICROSOFT_TENANT).toBe(
          '11111111-aaaa-1111-1111-111111111111',
        );
      });

      it('should require the allow list for a multi-tenant app', () => {
        expect(() =>
          validate({ ...microsoft, OIDC_MICROSOFT_TENANT: 'organizations' }),
        ).toThrow('OIDC_MICROSOFT_ALLOWED_TENANT_IDS is required');
        const env = validate({
          ...microsoft,
          OIDC_MICROSOFT_TENANT: 'common',
          OIDC_MICROSOFT_ALLOWED_TENANT_IDS: '*',
        });
        expect(env.OIDC_MICROSOFT_ALLOWED_TENANT_IDS).toEqual(['*']);
      });

      it('should refuse personal Microsoft accounts', () => {
        expect(() =>
          validate({ ...microsoft, OIDC_MICROSOFT_TENANT: 'consumers' }),
        ).toThrow('Personal Microsoft accounts (consumers) are not supported');
      });

      it.each(['contoso.onmicrosoft.com', '1234', 'organisations'])(
        'should refuse the tenant %s, which is not a GUID, organizations or common',
        (tenant) => {
          expect(() =>
            validate({ ...microsoft, OIDC_MICROSOFT_TENANT: tenant }),
          ).toThrow(
            'OIDC_MICROSOFT_TENANT must be a tenant id (GUID), organizations or common',
          );
        },
      );

      it('should require the tenant', () => {
        expect(() => validate(microsoft)).toThrow(
          'OIDC_MICROSOFT_TENANT is required',
        );
      });
    });
  });

  describe('in production', () => {
    const productionConfig = {
      ...validConfig,
      NODE_ENV: 'production',
      JWT_SECRET: 'a-production-secret-with-32-chars!',
      ALLOWED_ORIGINS: 'https://app.example.com',
      CLEANUP_API_KEY: 'a-production-cleanup-key',
      HEALTH_API_KEY: 'a-production-health-key',
    };

    it('should accept a strong secret, own API keys and an origin list', () => {
      expect(validate(productionConfig).NODE_ENV).toBe('production');
      const withoutKeys: Record<string, unknown> = { ...productionConfig };
      delete withoutKeys.CLEANUP_API_KEY;
      delete withoutKeys.HEALTH_API_KEY;
      expect(validate(withoutKeys).CLEANUP_API_KEY).toBeUndefined();
    });

    it.each([
      ['shorter than 32 characters', 'only-31-characters-long-secret!'],
      ['from .env.example', 'my-super-secret-jwt-key-for-local-dev-123'],
      ['from test/.env.e2e', 'e2e-secret-key-at-least-thirty-two-bytes'],
      ['of blank characters', ' '.repeat(40)],
    ])('should refuse a JWT_SECRET %s', (_case, secret) => {
      expect(() =>
        validate({ ...productionConfig, JWT_SECRET: secret }),
      ).toThrow(
        'In production JWT_SECRET must have at least 32 non-blank characters',
      );
    });

    it.each([
      ['CLEANUP_API_KEY', 'test-cleanup-api-key-123456'],
      ['HEALTH_API_KEY', 'test-health-api-key-123456'],
    ])('should refuse the example %s', (key, value) => {
      expect(() => validate({ ...productionConfig, [key]: value })).toThrow(
        `In production ${key} must not be an example value`,
      );
    });

    it.each([
      ['unset (defaults to *)', undefined],
      ['*', '*'],
      ['empty', ''],
      ['* among other origins', 'https://app.example.com, *'],
      ['only commas', ' , '],
    ])('should refuse ALLOWED_ORIGINS %s', (_case, origins) => {
      expect(() =>
        validate({ ...productionConfig, ALLOWED_ORIGINS: origins }),
      ).toThrow('In production ALLOWED_ORIGINS must list the allowed origins');
    });

    it.each(['true', 'TRUE'])('should refuse TRUST_PROXY %p', (value) => {
      expect(() =>
        validate({ ...productionConfig, TRUST_PROXY: value }),
      ).toThrow("In production TRUST_PROXY must not be 'true'");
    });

    it.each([
      ['1', 1],
      ['loopback, 10.0.0.0/8', 'loopback, 10.0.0.0/8'],
      ['false', false],
    ])('should accept TRUST_PROXY %p', (value, expected) => {
      expect(
        validate({ ...productionConfig, TRUST_PROXY: value }).TRUST_PROXY,
      ).toBe(expected);
    });

    it('should ignore a trailing comma in ALLOWED_ORIGINS', () => {
      expect(
        validate({
          ...productionConfig,
          ALLOWED_ORIGINS: 'https://app.example.com,',
        }).ALLOWED_ORIGINS,
      ).toBe('https://app.example.com,');
    });

    it('should run the checks when NODE_ENV is unset and say so', () => {
      const unset: Record<string, unknown> = {
        ...productionConfig,
        JWT_SECRET: 'my-super-secret-jwt-key-for-local-dev-123',
      };
      delete unset.NODE_ENV;

      expect(() => validate(unset)).toThrow(
        /JWT_SECRET[\s\S]*NODE_ENV is unset, so the production checks ran/,
      );
    });

    it('should default an unset NODE_ENV to development once the checks pass', () => {
      const unset: Record<string, unknown> = { ...productionConfig };
      delete unset.NODE_ENV;

      expect(validate(unset).NODE_ENV).toBe('development');
    });

    it('should keep accepting the example values outside production', () => {
      expect(
        validate({
          ...productionConfig,
          NODE_ENV: 'development',
          JWT_SECRET: 'my-super-secret-jwt-key-for-local-dev-123',
          CLEANUP_API_KEY: 'test-cleanup-api-key-123456',
          ALLOWED_ORIGINS: '*',
        }).ALLOWED_ORIGINS,
      ).toBe('*');
    });
  });
});
