import 'reflect-metadata';
import { PrismaClient, UserStatus } from '@prisma/client';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import * as dotenv from 'dotenv';
import * as argon2 from 'argon2';
import {
  DEFAULT_ADMIN_EMAIL,
  DEFAULT_ADMIN_NAME,
  DEFAULT_ADMIN_PASSWORD,
} from '../src/users/domain/default-admin';
import { argon2EnvSchema } from '../src/core/config/env.schema';
import { argon2Options } from '../src/users/infrastructure/crypto/argon2-options';
import { assertSeedAdminPassword } from '../src/users/infrastructure/seed/seed-admin-password';

dotenv.config();

/**
 * Prisma Seed Script
 * -------------------
 * This script is used to populate your database with initial data.
 * It is executed when running `npx prisma db seed`.
 */

const adminPlainPassword =
  process.env.SEED_ADMIN_PASSWORD || DEFAULT_ADMIN_PASSWORD;
// Checked before connecting, so production never gets an admin with a
// password everyone knows. A seed run elsewhere still creates it, and the
// app then refuses to start in production (DefaultAdminPasswordCheck)
if (
  process.env.NODE_ENV === 'production' &&
  adminPlainPassword === DEFAULT_ADMIN_PASSWORD
) {
  throw new Error(
    `Refusing to seed ${DEFAULT_ADMIN_EMAIL} with the default password in production: set SEED_ADMIN_PASSWORD`,
  );
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL environment variable is not set');
}

const pool = new Pool({ connectionString: databaseUrl });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  console.log('🌱 Starting database seeding...');

  // Same password policy as the API (PASSWORD_* variables, HIBP included),
  // before anything is written
  await assertSeedAdminPassword(adminPlainPassword, process.env, (message) =>
    console.warn(`⚠️  ${message}`),
  );

  // 1. Create Permission
  const basicViewPermission = await prisma.permission.upsert({
    where: { name: 'basic:view' },
    update: {},
    create: {
      name: 'basic:view',
      description: 'Basic view permission',
    },
  });
  console.log(`✅ Permission seeded: ${basicViewPermission.name}`);

  // 2. Create Roles
  const basicRole = await prisma.role.upsert({
    where: { name: 'BASIC' },
    update: {},
    create: {
      name: 'BASIC',
      description: 'Basic User Role',
      permissions: {
        connect: [{ id: basicViewPermission.id }],
      },
    },
  });
  console.log(`✅ Role seeded: ${basicRole.name}`);

  const adminRole = await prisma.role.upsert({
    where: { name: 'ADMIN' },
    update: {},
    create: {
      name: 'ADMIN',
      description: 'Administrator Role',
    },
  });
  console.log(`✅ Role seeded: ${adminRole.name}`);

  // 3. Create Admin User
  // The same parameters (and env) as the app, so the first login needs no rehash
  const adminPassword = await argon2.hash(
    adminPlainPassword,
    argon2Options(argon2EnvSchema.parse(process.env)),
  );
  const adminUser = await prisma.user.upsert({
    where: { email: DEFAULT_ADMIN_EMAIL },
    update: {},
    create: {
      email: DEFAULT_ADMIN_EMAIL,
      name: DEFAULT_ADMIN_NAME,
      password: adminPassword,
      status: UserStatus.ACTIVE,
      roles: {
        connect: [{ id: adminRole.id }],
      },
    },
  });
  console.log(`✅ User seeded: ${adminUser.email}`);

  console.log('✅ Seeding completed successfully.');
}

main()
  .then(async () => {
    await prisma.$disconnect();
    await pool.end();
  })
  .catch(async (e) => {
    console.error('❌ Error during seeding:', e);
    await prisma.$disconnect();
    await pool.end();
    process.exit(1);
  });
