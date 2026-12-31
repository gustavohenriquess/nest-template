/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import * as argon2 from 'argon2';
import { Client } from 'pg';
import { type INestApplication } from '@nestjs/common';
import { E2EHelper } from './utils/e2e-helper';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { CustomThrottlerGuard } from '@/core/guards/custom-throttler.guard';

const MIGRATION_SQL = readFileSync(
  join(
    __dirname,
    '..',
    'prisma/schema/migrations/20261230120000_users_email_case_insensitive/migration.sql',
  ),
  'utf8',
);

// Debt 114: e-mails are case-insensitive. One account per mailbox, and the
// login does not depend on how the user types the address
describe('Case-insensitive e-mail (e2e)', () => {
  const helper = new E2EHelper();
  let app: INestApplication;
  let prisma: PrismaService;
  let db: Client;
  let adminToken: string;

  const http = () => request(app.getHttpServer() as never);
  const createUser = (email: string) =>
    http()
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Case User', email, password: 'Password1-long-enough' });
  const login = (email: string, password: string) =>
    http().post('/api/v1/auth/login').send({ email, password });
  // The table as it was before the migration: no lower(email) index
  const dropLowerEmailIndex = () =>
    db.query('DROP INDEX "auth"."users_email_lower_key"');

  beforeAll(async () => {
    app = await helper.bootstrap();
    prisma = app.get(PrismaService);
    db = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    vi.spyOn(CustomThrottlerGuard.prototype, 'canActivate').mockResolvedValue(
      true,
    );
    await prisma.user.deleteMany({
      where: { email: { endsWith: 'email-case.test', mode: 'insensitive' } },
    });
    await prisma.user.create({
      data: {
        name: 'Case Admin',
        email: 'admin@email-case.test',
        password: await argon2.hash('Admin123!'),
        status: 'ACTIVE',
        roles: {
          connectOrCreate: {
            where: { name: 'ADMIN' },
            create: { name: 'ADMIN' },
          },
        },
      },
    });
    adminToken = (await login('admin@email-case.test', 'Admin123!').expect(200))
      .body.data.accessToken;
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.user.deleteMany({
      where: { email: { endsWith: 'email-case.test', mode: 'insensitive' } },
    });
    await db.end();
    await helper.teardown();
  });

  it('should refuse a second account that differs only in case (audit probe)', async () => {
    const first = await createUser('probe-case@email-case.test').expect(201);
    expect(first.body.data.email).toBe('probe-case@email-case.test');

    await createUser('Probe-Case@Email-Case.TEST').expect(409);
    expect(
      await prisma.user.count({
        where: {
          email: { equals: 'probe-case@email-case.test', mode: 'insensitive' },
        },
      }),
    ).toBe(1);
  });

  it('should store a new e-mail in lower case and log in with any case', async () => {
    const created = await createUser(' Mixed.Case@Email-Case.test').expect(201);
    expect(created.body.data.email).toBe('mixed.case@email-case.test');
    await prisma.user.update({
      where: { id: created.body.data.id },
      data: { status: 'ACTIVE' },
    });

    await login('MIXED.CASE@EMAIL-CASE.TEST', 'Password1-long-enough').expect(
      200,
    );
    await login('mixed.case@email-case.test', 'Password1-long-enough').expect(
      200,
    );
  });

  it('should reject at the database a row that differs only in case', async () => {
    await expect(
      db.query(
        `INSERT INTO "auth"."users" ("id", "name", "email", "password", "updatedAt")
         VALUES (gen_random_uuid(), 'Raw', 'PROBE-CASE@email-case.test', 'x', now())`,
      ),
    ).rejects.toThrow(/users_email_lower_key/);
  });

  it('should keep the login of an account stored in upper case before the migration', async () => {
    await dropLowerEmailIndex();
    // Saved before the API lowercased e-mails
    await db.query(
      `INSERT INTO "auth"."users" ("id", "name", "email", "password", "status", "updatedAt")
       VALUES (gen_random_uuid(), 'Legacy', 'Legacy.User@Email-Case.TEST', $1, 'ACTIVE', now())`,
      [await argon2.hash('Legacy123')],
    );

    // As `prisma migrate deploy` runs it
    await db.query(MIGRATION_SQL);

    const { rows } = await db.query<{ email: string }>(
      `SELECT "email" FROM "auth"."users" WHERE "name" = 'Legacy'`,
    );
    expect(rows).toEqual([{ email: 'legacy.user@email-case.test' }]);
    await login('Legacy.User@Email-Case.TEST', 'Legacy123').expect(200);
    await login('legacy.user@email-case.test', 'Legacy123').expect(200);
  });

  it('should make the migration fail with the colliding e-mails listed', async () => {
    await db.query('BEGIN');
    try {
      await dropLowerEmailIndex();
      await db.query(
        `INSERT INTO "auth"."users" ("id", "name", "email", "password", "updatedAt")
         VALUES (gen_random_uuid(), 'Dup', 'Dup@Email-Case.test', 'x', now()),
                (gen_random_uuid(), 'Dup', ' dup@email-case.test', 'x', now())`,
      );
      const error: Error = await db.query(MIGRATION_SQL).then(
        () => {
          throw new Error('the migration should have failed');
        },
        (failure: Error) => failure,
      );
      expect(error.message).toContain(
        'auth.users has e-mails that differ only in case or surrounding spaces: dup@email-case.test (',
      );
      expect(error.message).toContain('Dup@Email-Case.test');
      expect(error.message).toContain(' dup@email-case.test');
    } finally {
      await db.query('ROLLBACK');
    }
  });
});
