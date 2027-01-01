/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { CacheInterceptor } from '@/core/cache/interceptors/cache.interceptor';
import { E2EHelper } from './utils/e2e-helper';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { hashPassword } from './utils/hash-password';
import { type INestApplication } from '@nestjs/common';

describe('RolesController (e2e)', () => {
  const helper = new E2EHelper();
  let app: INestApplication;
  let prismaService: PrismaService;
  let adminToken: string;
  let basicToken: string;
  let testPermissionId: string;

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
        email: 'admin_role@example.com',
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
        email: 'basic_role@example.com',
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

    const perm = await prismaService.permission.create({
      data: { name: 'test:permission' },
    });
    testPermissionId = perm.id;

    const adminLoginRes = await request(app.getHttpServer() as never)
      .post('/api/v1/auth/login')
      .send({ email: 'admin_role@example.com', password });

    adminToken = adminLoginRes.body.data.accessToken;

    const basicLoginRes = await request(app.getHttpServer() as never)
      .post('/api/v1/auth/login')
      .send({ email: 'basic_role@example.com', password });

    basicToken = basicLoginRes.body.data.accessToken;
  });

  afterAll(async () => {
    await prismaService.role.deleteMany();
    await prismaService.permission.deleteMany();
    await prismaService.user.deleteMany();
    await helper.teardown();
  });

  it('/api/v1/roles (POST) - should create a role', async () => {
    const res = await request(app.getHttpServer() as never)
      .post('/api/v1/roles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'TEST_ROLE', permissionIds: [testPermissionId] })
      .expect(201);

    expect(res.body.data.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(res.body.data.name).toBe('TEST_ROLE');
    expect(res.body.data.permissions).toHaveLength(1);
    expect(res.body.data.permissions[0].id).toBe(testPermissionId);
    // Ids leave as UUID strings: no UniqueEntityId or entity props in the JSON
    expect(Object.keys(res.body.data as object).sort()).toEqual([
      'createdAt',
      'description',
      'id',
      'name',
      'permissions',
      'updatedAt',
    ]);
    expect(Object.keys(res.body.data.permissions[0] as object).sort()).toEqual([
      'createdAt',
      'description',
      'id',
      'name',
      'updatedAt',
    ]);
    expect(JSON.stringify(res.body)).not.toMatch(/"props"|"_id"|"value"/);
  });

  it('/api/v1/roles (GET) - should return paginated roles', async () => {
    await prismaService.role.create({
      data: { name: 'OTHER_ROLE' },
    });

    const res = await request(app.getHttpServer() as never)
      .get('/api/v1/roles?page=1&limit=10')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const total = await prismaService.role.count();
    expect(res.body.meta.pagination.total).toBe(total);
    expect(res.body.data).toHaveLength(Math.min(total, 10));
    expect(
      (res.body.data as { name: string }[]).map(({ name }) => name),
    ).toContain('OTHER_ROLE');
  });

  it('/api/v1/roles/:id (GET) - should return a role', async () => {
    const role = await prismaService.role.create({
      data: { name: 'VIEW_ROLE' },
    });

    const res = await request(app.getHttpServer() as never)
      .get(`/api/v1/roles/${role.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(res.body.data.name).toBe('VIEW_ROLE');
  });

  it('/api/v1/roles/:id (PATCH) - should update a role', async () => {
    const role = await prismaService.role.create({
      data: { name: 'UPDATE_ROLE' },
    });

    const res = await request(app.getHttpServer() as never)
      .patch(`/api/v1/roles/${role.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ description: 'Updated description', permissionIds: [] })
      .expect(200);

    expect(res.body.data.description).toBe('Updated description');
  });

  it('/api/v1/roles/:id (DELETE) - should delete a role', async () => {
    const role = await prismaService.role.create({
      data: { name: 'DELETE_ROLE' },
    });

    await request(app.getHttpServer() as never)
      .delete(`/api/v1/roles/${role.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(204);

    const deleted = await prismaService.role.findUnique({
      where: { id: role.id },
    });
    expect(deleted).toBeNull();
  });

  it('should return 403 for BASIC user on roles endpoints', async () => {
    const role = await prismaService.role.create({
      data: { name: 'FORBIDDEN_ROLE' },
    });

    await request(app.getHttpServer() as never)
      .post('/api/v1/roles')
      .set('Authorization', `Bearer ${basicToken}`)
      .send({ name: 'UNAUTHORIZED_ROLE' })
      .expect(403);

    await request(app.getHttpServer() as never)
      .get('/api/v1/roles?page=1&limit=10')
      .set('Authorization', `Bearer ${basicToken}`)
      .expect(403);

    await request(app.getHttpServer() as never)
      .get(`/api/v1/roles/${role.id}`)
      .set('Authorization', `Bearer ${basicToken}`)
      .expect(403);

    await request(app.getHttpServer() as never)
      .patch(`/api/v1/roles/${role.id}`)
      .set('Authorization', `Bearer ${basicToken}`)
      .send({ description: 'Should fail' })
      .expect(403);

    await request(app.getHttpServer() as never)
      .delete(`/api/v1/roles/${role.id}`)
      .set('Authorization', `Bearer ${basicToken}`)
      .expect(403);
  });

  it('should authorize before the cache interceptor runs', async () => {
    const intercept = vi.spyOn(CacheInterceptor.prototype, 'intercept');
    try {
      await request(app.getHttpServer() as never)
        .get('/api/v1/roles')
        .set('Authorization', `Bearer ${basicToken}`)
        .expect(403);
      expect(intercept).not.toHaveBeenCalled();

      await request(app.getHttpServer() as never)
        .get('/api/v1/roles')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(intercept).toHaveBeenCalledTimes(1);
    } finally {
      intercept.mockRestore();
    }
  });

  it('should return 404 when permissionIds do not exist', async () => {
    const role = await prismaService.role.create({
      data: { name: 'ORPHAN_ROLE' },
    });
    const permissionIds = [testPermissionId, randomUUID()];

    await request(app.getHttpServer() as never)
      .post('/api/v1/roles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'BROKEN_ROLE', permissionIds })
      .expect(404);

    await request(app.getHttpServer() as never)
      .patch(`/api/v1/roles/${role.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ permissionIds })
      .expect(404);
  });

  it('/api/v1/roles/:id (DELETE) - should protect ADMIN (400) and roles in use (409)', async () => {
    const admin = await prismaService.role.findUniqueOrThrow({
      where: { name: 'ADMIN' },
    });
    const basic = await prismaService.role.findUniqueOrThrow({
      where: { name: 'BASIC' },
    });

    await request(app.getHttpServer() as never)
      .delete(`/api/v1/roles/${admin.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);

    await request(app.getHttpServer() as never)
      .delete(`/api/v1/roles/${basic.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);
  });

  it('should return 400 for a non-UUID id and out-of-range pagination', async () => {
    await request(app.getHttpServer() as never)
      .get('/api/v1/roles/not-a-uuid')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);

    await request(app.getHttpServer() as never)
      .get('/api/v1/roles?limit=101')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);
    await request(app.getHttpServer() as never)
      .get('/api/v1/roles?page=0')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);
    await request(app.getHttpServer() as never)
      .get('/api/v1/roles?sortBy=description')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);
  });

  it('/api/v1/roles (GET) - should sort by name', async () => {
    await prismaService.role.createMany({
      data: [{ name: 'SORT_B_ROLE' }, { name: 'SORT_A_ROLE' }],
    });
    const names = async (sortOrder: string) => {
      const res = await request(app.getHttpServer() as never)
        .get(`/api/v1/roles?sortBy=name&sortOrder=${sortOrder}&limit=100`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      return (res.body.data as { name: string }[]).map((item) => item.name);
    };

    const asc = await names('asc');
    expect(asc.indexOf('SORT_A_ROLE')).toBeLessThan(asc.indexOf('SORT_B_ROLE'));
    const desc = await names('desc');
    expect(desc.indexOf('SORT_B_ROLE')).toBeLessThan(
      desc.indexOf('SORT_A_ROLE'),
    );
  });
});
