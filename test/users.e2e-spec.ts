/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
import request from 'supertest';
import { E2EHelper } from './utils/e2e-helper';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import * as argon2 from 'argon2';
import { INestApplication } from '@nestjs/common';

describe('UsersController (e2e)', () => {
  const helper = new E2EHelper();
  let app: INestApplication;
  let prismaService: PrismaService;
  let adminToken: string;

  beforeAll(async () => {
    app = await helper.bootstrap();
    prismaService = app.get<PrismaService>(PrismaService);

    // Clean up to avoid conflicts
    await prismaService.user.deleteMany();

    // Create an Admin user to get the token
    const password = 'StrongPassword123!';
    const hashedPassword = await argon2.hash(password);

    await prismaService.user.create({
      data: {
        email: 'admin@example.com',
        name: 'Admin User',
        password: hashedPassword,
        status: 'ACTIVE',
        roles: {
          connectOrCreate: {
            where: { name: 'ADMIN' },
            create: { name: 'ADMIN' },
          },
        },
      },
    });

    const loginRes = await request(app.getHttpServer() as never)
      .post('/api/v1/auth/login')
      .send({
        email: 'admin@example.com',
        password: password,
      });

    adminToken = loginRes.body.data.accessToken;
  });

  afterAll(async () => {
    await prismaService.user.deleteMany();
    await prismaService.role.deleteMany();
    await helper.teardown();
  });

  afterEach(async () => {
    // We want to delete the non-admin users only, or we can just delete all and recreate, but it's simpler to just clear specific emails
    await prismaService.user.deleteMany({
      where: {
        email: { not: 'admin@example.com' },
      },
    });
  });

  it('/api/v1/users (POST) - should create a user', async () => {
    const res = await request(app.getHttpServer() as never)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'John Doe',
        email: 'john@example.com',
        password: 'Password123!',
      })
      .expect(201);

    expect(res.body.data.id).toBeDefined();
    expect(res.body.data.name).toBe('John Doe');
    expect(res.body.data.email).toBe('john@example.com');
    expect(res.body.data.status).toBe('PENDING');
  });

  it('/api/v1/users (POST) - should save avatarUrl and ignore status (always PENDING)', async () => {
    const res = await request(app.getHttpServer() as never)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Jane Doe',
        email: 'jane@example.com',
        password: 'Password123!',
        avatarUrl: 'https://example.com/jane.png',
        status: 'ACTIVE',
      })
      .expect(201);

    expect(res.body.data.avatarUrl).toBe('https://example.com/jane.png');
    expect(res.body.data.status).toBe('PENDING');
  });

  it('/api/v1/users (GET) - should return paginated users', async () => {
    await prismaService.user.create({
      data: {
        name: 'John Doe',
        email: 'john@example.com',
        password: 'hashed-password',
      },
    });

    const res = await request(app.getHttpServer() as never)
      .get('/api/v1/users?page=1&limit=10')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    // We have the Admin + John Doe = 2 users
    expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    expect(res.body.meta.pagination.total).toBeGreaterThanOrEqual(1);
    expect(res.body.meta.pagination.page).toBe(1);
  });

  it('/api/v1/users (GET) - should sort by a whitelisted field and reject others', async () => {
    await prismaService.user.createMany({
      data: [
        { name: 'Zed', email: 'zed@example.com', password: 'hashed' },
        { name: 'Amy', email: 'amy@example.com', password: 'hashed' },
      ],
    });

    const asc = await request(app.getHttpServer() as never)
      .get('/api/v1/users?sortBy=name&sortOrder=asc')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const names = (asc.body.data as { name: string }[]).map(
      (user) => user.name,
    );
    expect(names.indexOf('Amy')).toBeLessThan(names.indexOf('Zed'));

    await request(app.getHttpServer() as never)
      .get('/api/v1/users?sortBy=password')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);
  });

  it('/api/v1/users/:id (PATCH) - should update user', async () => {
    const user = await prismaService.user.create({
      data: {
        name: 'John Doe',
        email: 'john@example.com',
        password: 'hashed-password',
      },
    });

    const res = await request(app.getHttpServer() as never)
      .patch(`/api/v1/users/${user.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'John Updated',
      })
      .expect(200);

    expect(res.body.data.name).toBe('John Updated');
  });

  it('/api/v1/users/:id (PATCH) - should clear avatarUrl with null and keep it when omitted', async () => {
    const user = await prismaService.user.create({
      data: {
        name: 'John Doe',
        email: 'john@example.com',
        password: 'hashed-password',
        avatarUrl: 'https://example.com/avatar.png',
      },
    });

    await request(app.getHttpServer() as never)
      .patch(`/api/v1/users/${user.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'John Updated' })
      .expect(200);
    const kept = await prismaService.user.findUnique({
      where: { id: user.id },
    });
    expect(kept?.avatarUrl).toBe('https://example.com/avatar.png');

    await request(app.getHttpServer() as never)
      .patch(`/api/v1/users/${user.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ avatarUrl: null })
      .expect(200);
    const cleared = await prismaService.user.findUnique({
      where: { id: user.id },
    });
    expect(cleared?.avatarUrl).toBeNull();
  });

  it('/api/v1/users/:id (DELETE) - should soft delete user', async () => {
    const user = await prismaService.user.create({
      data: {
        name: 'John Doe',
        email: 'john@example.com',
        password: 'hashed-password',
      },
    });

    await request(app.getHttpServer() as never)
      .delete(`/api/v1/users/${user.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(204);

    const deletedUser = await prismaService.user.findFirst({
      where: { id: user.id },
    });

    expect(deletedUser?.status).toBe('INACTIVE');
    expect(deletedUser?.deletedAt).toBeInstanceOf(Date);
  });

  it('/api/v1/users (POST) - should return 409 when the email belongs to a soft-deleted user', async () => {
    await prismaService.user.create({
      data: {
        name: 'John Doe',
        email: 'john@example.com',
        password: 'hashed-password',
        status: 'INACTIVE',
        deletedAt: new Date(),
      },
    });

    await request(app.getHttpServer() as never)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'John Doe',
        email: 'john@example.com',
        password: 'Password123!',
      })
      .expect(409);
  });

  it('/api/v1/users (POST) - concurrent creates with the same email never return 500', async () => {
    const create = () =>
      request(app.getHttpServer() as never)
        .post('/api/v1/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Race',
          email: 'race@example.com',
          password: 'Password123!',
        });

    const responses = await Promise.all([create(), create(), create()]);
    const statuses = responses.map((res) => res.status).sort();

    expect(statuses.filter((status) => status === 201)).toHaveLength(1);
    expect(statuses.filter((status) => status === 409)).toHaveLength(2);
    // A 409 comes from the use case check or from the P2002 race, and never
    // leaks the table or constraint name
    for (const res of responses.filter(({ status }) => status === 409)) {
      expect(
        (res.body as { error: { message: string } }).error.message,
      ).toMatch(/^Email is already in use$/);
    }
  });

  it('/api/v1/users/:id (DELETE) - should revoke sessions, refresh tokens and access tokens', async () => {
    const password = 'Password123!';
    const user = await prismaService.user.create({
      data: {
        name: 'John Doe',
        email: 'john@example.com',
        password: await argon2.hash(password),
        status: 'ACTIVE',
      },
    });
    const login = await request(app.getHttpServer() as never)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password })
      .expect(200);
    const userToken = login.body.data.accessToken as string;

    await request(app.getHttpServer() as never)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);

    await request(app.getHttpServer() as never)
      .delete(`/api/v1/users/${user.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(204);

    await request(app.getHttpServer() as never)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(401);
    expect(
      await prismaService.session.count({
        where: { userId: user.id, revokedAt: null },
      }),
    ).toBe(0);
    expect(
      await prismaService.refreshToken.count({
        where: { userId: user.id, isRevoked: false },
      }),
    ).toBe(0);
  });

  it('should return 400 for a non-UUID id', async () => {
    await request(app.getHttpServer() as never)
      .get('/api/v1/users/not-a-uuid')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);
  });
});
