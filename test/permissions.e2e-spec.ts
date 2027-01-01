/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
import request from 'supertest';
import { E2EHelper } from './utils/e2e-helper';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { hashPassword } from './utils/hash-password';
import { type INestApplication } from '@nestjs/common';

describe('PermissionsController (e2e)', () => {
  const helper = new E2EHelper();
  let app: INestApplication;
  let prismaService: PrismaService;
  let adminToken: string;
  let basicToken: string;

  beforeAll(async () => {
    app = await helper.bootstrap();
    prismaService = app.get<PrismaService>(PrismaService);

    await prismaService.role.deleteMany();
    await prismaService.permission.deleteMany();
    await prismaService.user.deleteMany();

    const password = 'StrongPassword123!';
    const hashedPassword = await hashPassword(password);

    await prismaService.user.create({
      data: {
        email: 'admin_perm@example.com',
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

    await prismaService.user.create({
      data: {
        email: 'basic_perm@example.com',
        name: 'Basic User',
        password: hashedPassword,
        status: 'ACTIVE',
        roles: {
          connectOrCreate: {
            where: { name: 'BASIC' },
            create: { name: 'BASIC' },
          },
        },
      },
    });

    const adminLoginRes = await request(app.getHttpServer() as never)
      .post('/api/v1/auth/login')
      .send({ email: 'admin_perm@example.com', password });

    adminToken = adminLoginRes.body.data.accessToken;

    const basicLoginRes = await request(app.getHttpServer() as never)
      .post('/api/v1/auth/login')
      .send({ email: 'basic_perm@example.com', password });

    basicToken = basicLoginRes.body.data.accessToken;
  });

  afterAll(async () => {
    await prismaService.role.deleteMany();
    await prismaService.permission.deleteMany();
    await prismaService.user.deleteMany();
    await helper.teardown();
  });

  it('/api/v1/permissions (POST) - should create a permission', async () => {
    const res = await request(app.getHttpServer() as never)
      .post('/api/v1/permissions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'users:read', description: 'Read users' })
      .expect(201);

    expect(res.body.data.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(res.body.data.name).toBe('users:read');
    expect(Object.keys(res.body.data as object).sort()).toEqual([
      'createdAt',
      'description',
      'id',
      'name',
      'updatedAt',
    ]);
  });

  it('/api/v1/permissions (GET) - should return paginated permissions', async () => {
    await prismaService.permission.create({
      data: { name: 'users:write', description: 'Write users' },
    });

    const res = await request(app.getHttpServer() as never)
      .get('/api/v1/permissions?page=1&limit=10')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const total = await prismaService.permission.count();
    expect(res.body.meta.pagination.total).toBe(total);
    expect(res.body.data).toHaveLength(Math.min(total, 10));
    expect(
      (res.body.data as { name: string }[]).map(({ name }) => name),
    ).toContain('users:write');
  });

  it('/api/v1/permissions/:id (GET) - should return a permission', async () => {
    const permission = await prismaService.permission.create({
      data: { name: 'users:delete' },
    });

    const res = await request(app.getHttpServer() as never)
      .get(`/api/v1/permissions/${permission.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(res.body.data.name).toBe('users:delete');
  });

  it('/api/v1/permissions/:id (PATCH) - should update a permission', async () => {
    const permission = await prismaService.permission.create({
      data: { name: 'posts:read' },
    });

    const res = await request(app.getHttpServer() as never)
      .patch(`/api/v1/permissions/${permission.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ description: 'Updated description' })
      .expect(200);

    expect(res.body.data.description).toBe('Updated description');
  });

  it('/api/v1/permissions/:id (DELETE) - should delete a permission', async () => {
    const permission = await prismaService.permission.create({
      data: { name: 'posts:write' },
    });

    await request(app.getHttpServer() as never)
      .delete(`/api/v1/permissions/${permission.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(204);

    const deleted = await prismaService.permission.findUnique({
      where: { id: permission.id },
    });
    expect(deleted).toBeNull();
  });

  it('should return 403 for BASIC user on permissions endpoints', async () => {
    const permission = await prismaService.permission.create({
      data: { name: 'forbidden:perm' },
    });

    await request(app.getHttpServer() as never)
      .post('/api/v1/permissions')
      .set('Authorization', `Bearer ${basicToken}`)
      .send({ name: 'unauthorized:perm' })
      .expect(403);

    await request(app.getHttpServer() as never)
      .get('/api/v1/permissions?page=1&limit=10')
      .set('Authorization', `Bearer ${basicToken}`)
      .expect(403);

    await request(app.getHttpServer() as never)
      .get(`/api/v1/permissions/${permission.id}`)
      .set('Authorization', `Bearer ${basicToken}`)
      .expect(403);

    await request(app.getHttpServer() as never)
      .patch(`/api/v1/permissions/${permission.id}`)
      .set('Authorization', `Bearer ${basicToken}`)
      .send({ description: 'Should fail' })
      .expect(403);

    await request(app.getHttpServer() as never)
      .delete(`/api/v1/permissions/${permission.id}`)
      .set('Authorization', `Bearer ${basicToken}`)
      .expect(403);
  });

  it('/api/v1/permissions/:id (DELETE) - should return 409 when the permission is in use', async () => {
    const permission = await prismaService.permission.create({
      data: { name: 'linked:perm', roles: { connect: { name: 'BASIC' } } },
    });

    await request(app.getHttpServer() as never)
      .delete(`/api/v1/permissions/${permission.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);
  });

  it('should return 400 for a non-UUID id and out-of-range pagination', async () => {
    await request(app.getHttpServer() as never)
      .get('/api/v1/permissions/not-a-uuid')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);

    await request(app.getHttpServer() as never)
      .get('/api/v1/permissions?limit=101')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);
    await request(app.getHttpServer() as never)
      .get('/api/v1/permissions?page=0')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);
    await request(app.getHttpServer() as never)
      .get('/api/v1/permissions?sortBy=description')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);
  });

  it('/api/v1/permissions (GET) - should sort by name', async () => {
    await prismaService.permission.createMany({
      data: [{ name: 'sort:b' }, { name: 'sort:a' }],
    });
    const names = async (sortOrder: string) => {
      const res = await request(app.getHttpServer() as never)
        .get(`/api/v1/permissions?sortBy=name&sortOrder=${sortOrder}&limit=100`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      return (res.body.data as { name: string }[]).map((item) => item.name);
    };

    const asc = await names('asc');
    expect(asc.indexOf('sort:a')).toBeLessThan(asc.indexOf('sort:b'));
    const desc = await names('desc');
    expect(desc.indexOf('sort:b')).toBeLessThan(desc.indexOf('sort:a'));
  });
});
