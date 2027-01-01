/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
import request from 'supertest';
import { hashPassword } from './utils/hash-password';
import { type INestApplication } from '@nestjs/common';
import { E2EHelper } from './utils/e2e-helper';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { CustomThrottlerGuard } from '@/core/guards/custom-throttler.guard';
import { ErrorCode } from '@/core/errors/error-codes';
import {
  ROLE_REPOSITORY,
  type RoleRepository,
} from '@/roles/domain/repositories/role.repository';
import {
  PERMISSION_REPOSITORY,
  type PermissionRepository,
} from '@/permissions/domain/repositories/permission.repository';
import {
  PERMISSION_READER,
  type PermissionReader,
} from '@/permissions/application/ports/permission-reader.port';

// Debt 115: a row deleted between the use case's read and the repository's
// update (Prisma P2025) answers 404, not 500
describe('Update racing a delete in Roles and Permissions (e2e)', () => {
  const helper = new E2EHelper();
  let app: INestApplication;
  let prisma: PrismaService;
  let adminToken: string;

  const http = () => request(app.getHttpServer() as never);
  const patch = (path: string) =>
    http()
      .patch(`/api/v1/${path}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ description: 'updated' });

  beforeAll(async () => {
    app = await helper.bootstrap();
    prisma = app.get(PrismaService);
    vi.spyOn(CustomThrottlerGuard.prototype, 'canActivate').mockResolvedValue(
      true,
    );
    await prisma.user.deleteMany({
      where: { email: { endsWith: '@race.test' } },
    });
    await prisma.user.create({
      data: {
        name: 'Race Admin',
        email: 'admin@race.test',
        password: await hashPassword('Admin123!'),
        status: 'ACTIVE',
        roles: {
          connectOrCreate: {
            where: { name: 'ADMIN' },
            create: { name: 'ADMIN' },
          },
        },
      },
    });
    const login = await http()
      .post('/api/v1/auth/login')
      .send({ email: 'admin@race.test', password: 'Admin123!' })
      .expect(200);
    adminToken = login.body.data.accessToken;
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.role.deleteMany({ where: { name: { startsWith: 'RACE_' } } });
    await prisma.permission.deleteMany({
      where: { name: { startsWith: 'race:' } },
    });
    await prisma.user.deleteMany({
      where: { email: { endsWith: '@race.test' } },
    });
    await helper.teardown();
  });

  it('should answer 404 when the role is deleted after the read', async () => {
    const role = await prisma.role.create({ data: { name: 'RACE_ROLE' } });
    const roles = app.get<RoleRepository>(ROLE_REPOSITORY);
    const findById = roles.findById.bind(roles);
    vi.spyOn(roles, 'findById').mockImplementationOnce(async (id) => {
      const found = await findById(id);
      await prisma.role.delete({ where: { id } });
      return found;
    });

    const res = await patch(`roles/${role.id}`).expect(404);
    expect(res.body.error.code).toBe(ErrorCode.NOT_FOUND);
  });

  it('should answer 404 when the permission is deleted after the read', async () => {
    const permission = await prisma.permission.create({
      data: { name: 'race:permission' },
    });
    const permissions = app.get<PermissionRepository>(PERMISSION_REPOSITORY);
    const findById = permissions.findById.bind(permissions);
    vi.spyOn(permissions, 'findById').mockImplementationOnce(async (id) => {
      const found = await findById(id);
      await prisma.permission.delete({ where: { id } });
      return found;
    });

    const res = await patch(`permissions/${permission.id}`).expect(404);
    expect(res.body.error.code).toBe(ErrorCode.NOT_FOUND);
  });

  // Debt 133: a permission deleted between resolvePermissions and the write
  // answered 500 (P2003) or 404 "Role not found" (P2025) for a role that exists
  describe('a permission deleted after resolvePermissions', () => {
    const deleteAfterRead = () => {
      const reader = app.get<PermissionReader>(PERMISSION_READER);
      const findByIds = reader.findByIds.bind(reader);
      vi.spyOn(reader, 'findByIds').mockImplementationOnce(async (ids) => {
        const found = await findByIds(ids);
        await prisma.permission.deleteMany({ where: { id: { in: ids } } });
        return found;
      });
    };

    it('should answer 404 "Permission not found" on PATCH /roles/:id', async () => {
      const role = await prisma.role.create({ data: { name: 'RACE_PERM' } });
      const permission = await prisma.permission.create({
        data: { name: 'race:patch' },
      });
      deleteAfterRead();

      const res = await http()
        .patch(`/api/v1/roles/${role.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ permissionIds: [permission.id] })
        .expect(404);
      expect(res.body.error.code).toBe(ErrorCode.NOT_FOUND);
      expect(res.body.error.message).toBe('Permission not found');
    });

    it('should answer 404 "Permission not found" on POST /roles', async () => {
      const permission = await prisma.permission.create({
        data: { name: 'race:post' },
      });
      deleteAfterRead();

      const res = await http()
        .post('/api/v1/roles')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'RACE_POST', permissionIds: [permission.id] })
        .expect(404);
      expect(res.body.error.code).toBe(ErrorCode.NOT_FOUND);
      expect(res.body.error.message).toBe('Permission not found');
    });

    it('should never answer 500 for a PATCH with permissionIds racing the permission DELETE', async () => {
      const role = await prisma.role.create({ data: { name: 'RACE_SET' } });
      const answers = new Set<string>();
      for (let i = 0; i < 20; i++) {
        const permission = await prisma.permission.create({
          data: { name: `race:set:${i}` },
        });
        const [res] = await Promise.all([
          http()
            .patch(`/api/v1/roles/${role.id}`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ permissionIds: [permission.id] }),
          new Promise((resolve) => setTimeout(resolve, i % 8)).then(() =>
            prisma.permission.deleteMany({ where: { id: permission.id } }),
          ),
        ]);
        // resolvePermissions names the missing ids: "Permission not found: <id>"
        answers.add(
          res.status === 404
            ? `404 ${(res.body.error.message as string).split(':')[0]}`
            : String(res.status),
        );
      }
      for (const answer of answers) {
        expect(['200', '404 Permission not found']).toContain(answer);
      }
    });
  });

  it('should never answer 500 for a PATCH racing a DELETE (audit probe)', async () => {
    const statuses = new Set<number>();
    for (let i = 0; i < 20; i++) {
      const role = await prisma.role.create({ data: { name: `RACE_${i}` } });
      const [res] = await Promise.all([
        patch(`roles/${role.id}`),
        new Promise((resolve) => setTimeout(resolve, i % 8)).then(() =>
          prisma.role.delete({ where: { id: role.id } }),
        ),
      ]);
      statuses.add(res.status);
    }
    expect([...statuses].every((s) => s === 200 || s === 404)).toBe(true);
  });
});
