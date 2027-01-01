/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import request from 'supertest';
import { hashPassword } from './utils/hash-password';
import { Pool } from 'pg';
import { ConfigModule } from '@nestjs/config';
import { validate } from '@/core/config/env.schema';

// Debt 113: with NODE_ENV=production the app refuses to boot with the
// example JWT secret and API keys or with CORS open to any origin.
// ConfigModule reads process.env when AppModule is imported, so each case
// sets it first
const setEnv = (overrides: Record<string, string | undefined>) => {
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
};
const bootWith = async (overrides: Record<string, string | undefined>) => {
  setEnv(overrides);
  // A fresh AppModule, which runs ConfigModule.forRoot with this env
  vi.resetModules();
  const { E2EHelper } = await import('./utils/e2e-helper.js');
  return new E2EHelper();
};

const PRODUCTION_ENV = {
  NODE_ENV: 'production',
  JWT_SECRET: 'a-production-only-secret-of-32-plus-chars',
  CLEANUP_API_KEY: 'a-production-cleanup-key',
  HEALTH_API_KEY: 'a-production-health-key',
  ALLOWED_ORIGINS: 'https://app.example.com',
};

// Plain pg on this worker's clone of the template database, outside the app
// under test. The template may already hold the seed admin with admin123
const db = () => new Pool({ connectionString: process.env.DATABASE_URL });
const setAdminPassword = async (password: string) => {
  const pool = db();
  try {
    await pool.query(
      `INSERT INTO "auth"."users" ("id", "name", "email", "password", "status", "updatedAt")
       VALUES (gen_random_uuid(), 'Administrator', 'admin@admin.com', $1, 'ACTIVE', now())
       ON CONFLICT ("email") DO UPDATE SET "password" = EXCLUDED."password"`,
      [await hashPassword(password)],
    );
  } finally {
    await pool.end();
  }
};

// Another user with the ADMIN role, e.g. the seed admin renamed by PATCH
const RENAMED_ADMIN_EMAIL = 'renamed-admin@guards.test';
const createRenamedAdmin = async (password: string) => {
  const pool = db();
  try {
    const role = await pool.query<{ id: string }>(
      `INSERT INTO "auth"."roles" ("id", "name", "updatedAt")
       VALUES (gen_random_uuid(), 'ADMIN', now())
       ON CONFLICT ("name") DO UPDATE SET "name" = EXCLUDED."name"
       RETURNING "id"`,
    );
    const user = await pool.query<{ id: string }>(
      `INSERT INTO "auth"."users" ("id", "name", "email", "password", "status", "updatedAt")
       VALUES (gen_random_uuid(), 'Renamed admin', $1, $2, 'ACTIVE', now())
       RETURNING "id"`,
      [RENAMED_ADMIN_EMAIL, await hashPassword(password)],
    );
    await pool.query(
      `INSERT INTO "auth"."_RoleToUser" ("A", "B") VALUES ($1, $2)`,
      [role.rows[0].id, user.rows[0].id],
    );
  } finally {
    await pool.end();
  }
};

const deleteAdmin = async () => {
  const pool = db();
  await pool.query(`DELETE FROM "auth"."users" WHERE "email" = ANY($1)`, [
    ['admin@admin.com', RENAMED_ADMIN_EMAIL],
  ]);
  await pool.end();
};

describe('Production environment guards (e2e)', () => {
  const original = { ...process.env };

  afterEach(async () => {
    process.env = { ...original };
    await deleteAdmin();
  });

  it('should refuse to boot with the example secrets and CORS *', async () => {
    setEnv({
      NODE_ENV: 'production',
      // test/.env.e2e values, published in the repository
      JWT_SECRET: 'e2e-secret-key-at-least-thirty-two-bytes',
      CLEANUP_API_KEY: 'test-cleanup-api-key-123456',
      HEALTH_API_KEY: 'test-health-api-key-123456',
      ALLOWED_ORIGINS: undefined,
    });

    // The same call AppModule makes on import. Awaited here, so the rejection
    // is handled instead of surfacing from the import as an unhandled one
    await expect(
      ConfigModule.forRoot({ validate, isGlobal: true }),
    ).rejects.toThrow(
      /JWT_SECRET[\s\S]*CLEANUP_API_KEY[\s\S]*HEALTH_API_KEY[\s\S]*ALLOWED_ORIGINS/,
    );
  });

  // Debt 134: 'true' trusts any X-Forwarded-For, so every forged address
  // got its own login rate-limit bucket and a fake IP in login_audits
  it("should refuse to boot with TRUST_PROXY 'true'", async () => {
    setEnv({ ...PRODUCTION_ENV, TRUST_PROXY: 'true' });

    await expect(
      ConfigModule.forRoot({ validate, isGlobal: true }),
    ).rejects.toThrow("In production TRUST_PROXY must not be 'true'");
  });

  // A fresh boot per value: ConfigModule writes the parsed env back
  it.each(['1', 'loopback, 10.0.0.0/8'])(
    'should boot with TRUST_PROXY %p (a hop count or an address list)',
    async (trustProxy) => {
      await setAdminPassword('a-strong-admin-password');
      const helper = await bootWith({
        ...PRODUCTION_ENV,
        TRUST_PROXY: trustProxy,
      });
      try {
        const app = await helper.bootstrap();
        await request(app.getHttpServer() as never)
          .get('/api/v1/health')
          .expect(200);
      } finally {
        await helper.teardown();
      }
    },
  );

  it('should boot with a strong secret, own API keys and an origin list', async () => {
    // A known strong password, whatever the template database holds
    await setAdminPassword('a-strong-admin-password');
    const helper = await bootWith(PRODUCTION_ENV);
    const app = await helper.bootstrap();
    try {
      const res = await request(app.getHttpServer() as never)
        .get('/api/v1/health')
        .expect(200);
      expect(res.body.data.status).toBe('ok');
    } finally {
      await helper.teardown();
    }
  });

  // A seed run without NODE_ENV=production (laptop, CI) creates the admin
  // with admin123, and a later seed never changes an existing password
  describe('seed admin with the default password', () => {
    it('should refuse to start in production while the admin has admin123', async () => {
      await setAdminPassword('admin123');
      const helper = await bootWith(PRODUCTION_ENV);
      try {
        await expect(helper.bootstrap()).rejects.toThrow(
          'Refusing to start in production: admin@admin.com still has the seed default password',
        );
      } finally {
        await helper.teardown();
      }
    });

    // ConfigModule writes its default NODE_ENV=development into process.env
    // before the check runs, so this needs the value captured at boot
    it('should refuse to start with NODE_ENV unset while the admin has admin123', async () => {
      await setAdminPassword('admin123');
      const helper = await bootWith({ ...PRODUCTION_ENV, NODE_ENV: undefined });
      try {
        await expect(helper.bootstrap()).rejects.toThrow(
          'Refusing to start in production: admin@admin.com still has the seed default password',
        );
      } finally {
        await helper.teardown();
      }
    });

    // Debt 136: renaming the seed admin used to keep admin123 and boot
    it('should refuse to start while any ADMIN has admin123, whatever the e-mail', async () => {
      await setAdminPassword('a-strong-admin-password');
      await createRenamedAdmin('admin123');
      const helper = await bootWith(PRODUCTION_ENV);
      try {
        await expect(helper.bootstrap()).rejects.toThrow(
          `Refusing to start in production: ${RENAMED_ADMIN_EMAIL} still has the seed default password`,
        );
      } finally {
        await helper.teardown();
      }
    });

    it('should start once the admin password is changed', async () => {
      await setAdminPassword('a-new-admin-password');
      const helper = await bootWith(PRODUCTION_ENV);
      try {
        const app = await helper.bootstrap();
        await request(app.getHttpServer() as never)
          .get('/api/v1/health')
          .expect(200);
      } finally {
        await helper.teardown();
      }
    });
  });
});
