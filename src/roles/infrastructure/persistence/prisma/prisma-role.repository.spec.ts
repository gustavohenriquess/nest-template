import { UniqueEntityId } from '@/core/entities/unique-entity-id';
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import { Test, type TestingModule } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import { NotFoundError } from '@/core/errors/domain.error';
import { PrismaRoleRepository } from './prisma-role.repository';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { Role } from '@/roles/domain/entities/role.entity';
import { Permission } from '@/permissions/domain/entities/permission.entity';

// Only the Prisma delegates the repository uses
const createPrismaMock = () => {
  const mock = {
    $queryRaw: vi.fn(),
    $transaction: vi.fn((fn: (tx: unknown) => unknown): unknown => fn(mock)),
    role: {
      create: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  };
  return mock;
};

describe('PrismaRoleRepository', () => {
  let repository: PrismaRoleRepository;
  let prisma: ReturnType<typeof createPrismaMock>;

  beforeEach(async () => {
    prisma = createPrismaMock();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PrismaRoleRepository,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    repository = module.get<PrismaRoleRepository>(PrismaRoleRepository);
  });

  it('should be defined', () => {
    expect(repository).toBeDefined();
  });

  it('should create role', async () => {
    const role = Role.create({ name: 'ADMIN' });
    prisma.role.create.mockResolvedValue({
      id: '1',
      name: 'ADMIN',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const result = await repository.create(role);
    expect(result.name).toBe('ADMIN');
  });

  it('should create role with permissions', async () => {
    const role = Role.create({
      name: 'ADMIN',
      permissions: [
        Permission.create({ name: 'users' }, new UniqueEntityId('1')),
      ],
    });
    prisma.role.create.mockResolvedValue({
      id: '1',
      name: 'ADMIN',
      createdAt: new Date(),
      updatedAt: new Date(),
      permissions: [{ id: '1', name: 'users' }],
    });

    const result = await repository.create(role);
    expect(result.permissions).toBeDefined();
    expect(prisma.role.create.mock.calls[0][0].data.permissions).toEqual({
      connect: [{ id: '1' }],
    });
  });

  it('should find by id', async () => {
    prisma.role.findUnique.mockResolvedValue({
      id: '1',
      name: 'ADMIN',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const result = await repository.findById('1');
    expect(result?.id.toString()).toBe('1');
  });

  it('should return null if findById not found', async () => {
    prisma.role.findUnique.mockResolvedValue(null);
    const result = await repository.findById('1');
    expect(result).toBeNull();
  });

  it('should find by name', async () => {
    prisma.role.findUnique.mockResolvedValue({
      id: '1',
      name: 'ADMIN',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const result = await repository.findByName('ADMIN');
    expect(result?.name).toBe('ADMIN');
  });

  it('should return null if findByName not found', async () => {
    prisma.role.findUnique.mockResolvedValue(null);
    const result = await repository.findByName('ADMIN');
    expect(result).toBeNull();
  });

  it('should map to domain without permissions', async () => {
    prisma.role.findUnique.mockResolvedValue({
      id: '1',
      name: 'ADMIN',
      createdAt: new Date(),
      updatedAt: new Date(),
      permissions: undefined,
    });
    const result = await repository.findById('1');
    expect(result?.permissions).toBeUndefined();
  });

  it('should find all paginated', async () => {
    prisma.role.findMany.mockResolvedValue([
      { id: '1', name: 'ADMIN', createdAt: new Date(), updatedAt: new Date() },
    ]);
    prisma.role.count.mockResolvedValue(1);

    const result = await repository.findAll(1, 10);
    expect(result.items).toHaveLength(1);
    expect(result.total).toBe(1);
    expect(prisma.role.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
    );
  });

  it('should sort roles by the requested field', async () => {
    prisma.role.findMany.mockResolvedValue([]);
    prisma.role.count.mockResolvedValue(0);

    await repository.findAll(1, 10, { sortBy: 'name', sortOrder: 'asc' });
    expect(prisma.role.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
    );
  });

  it('should update role', async () => {
    prisma.role.update.mockResolvedValue({
      id: '1',
      name: 'UPDATED',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const result = await repository.update('1', { name: 'UPDATED' });
    expect(result.name).toBe('UPDATED');
  });

  it('should update role with permissions', async () => {
    prisma.role.update.mockResolvedValue({
      id: '1',
      name: 'UPDATED',
      createdAt: new Date(),
      updatedAt: new Date(),
      permissions: [],
    });
    const result = await repository.update('1', {
      name: 'UPDATED',
      permissions: [
        Permission.create({ name: 'users' }, new UniqueEntityId('2')),
      ],
    });
    expect(result.name).toBe('UPDATED');
    expect(prisma.role.update.mock.calls[0][0].data.permissions).toEqual({
      set: [{ id: '2' }],
    });
  });

  const prismaError = (code: string) =>
    new Prisma.PrismaClientKnownRequestError(code, {
      code,
      clientVersion: 'test',
    });

  it('should map a role deleted before the update (P2025) to NotFoundError', async () => {
    prisma.role.update.mockRejectedValue(prismaError('P2025'));
    prisma.role.findUnique.mockResolvedValue(null);

    await expect(repository.update('1', { description: 'x' })).rejects.toThrow(
      new NotFoundError('Role not found'),
    );
  });

  it.each(['P2025', 'P2003'])(
    'should map a permission deleted before the update (%s) to NotFoundError',
    async (code) => {
      prisma.role.update.mockRejectedValue(prismaError(code));
      prisma.role.findUnique.mockResolvedValue({ id: '1' });

      await expect(
        repository.update('1', {
          permissions: [
            Permission.create({ name: 'users' }, new UniqueEntityId('2')),
          ],
        }),
      ).rejects.toThrow(new NotFoundError('Permission not found'));
    },
  );

  it('should rethrow any other error of the update', async () => {
    const error = prismaError('P2002');
    prisma.role.update.mockRejectedValue(error);

    await expect(repository.update('1', { description: 'x' })).rejects.toBe(
      error,
    );
    expect(prisma.role.findUnique).not.toHaveBeenCalled();
  });

  it.each(['P2025', 'P2003'])(
    'should map a permission deleted before the create (%s) to NotFoundError',
    async (code) => {
      prisma.role.create.mockRejectedValue(prismaError(code));

      await expect(
        repository.create(Role.create({ name: 'ADMIN' })),
      ).rejects.toThrow(new NotFoundError('Permission not found'));
    },
  );

  it('should rethrow any other error of the create', async () => {
    const error = new Error('boom');
    prisma.role.create.mockRejectedValue(error);

    await expect(
      repository.create(Role.create({ name: 'ADMIN' })),
    ).rejects.toBe(error);
  });

  it('should delete the role inside a locked transaction when unused', async () => {
    prisma.role.findFirst.mockResolvedValue(null);
    prisma.role.delete.mockResolvedValue({});

    await expect(repository.deleteIfUnused('1')).resolves.toBe(true);
    expect(prisma.$queryRaw).toHaveBeenCalled();
    expect(prisma.role.delete).toHaveBeenCalledWith({ where: { id: '1' } });
  });

  it('should keep the role when it is in use', async () => {
    prisma.role.findFirst.mockResolvedValue({ id: '1' });

    await expect(repository.deleteIfUnused('1')).resolves.toBe(false);
    expect(prisma.role.delete).not.toHaveBeenCalled();
  });
});
