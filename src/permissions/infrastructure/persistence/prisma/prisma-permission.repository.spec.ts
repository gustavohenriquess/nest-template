import { Test, type TestingModule } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import { NotFoundError } from '@/core/errors/domain.error';
import { PrismaPermissionRepository } from './prisma-permission.repository';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { Permission } from '@/permissions/domain/entities/permission.entity';

// Only the Prisma delegates the repository uses
const createPrismaMock = () => {
  const mock = {
    $queryRaw: vi.fn(),
    $transaction: vi.fn((fn: (tx: unknown) => unknown): unknown => fn(mock)),
    permission: {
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

describe('PrismaPermissionRepository', () => {
  let repository: PrismaPermissionRepository;
  let prisma: ReturnType<typeof createPrismaMock>;

  beforeEach(async () => {
    prisma = createPrismaMock();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PrismaPermissionRepository,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    repository = module.get<PrismaPermissionRepository>(
      PrismaPermissionRepository,
    );
  });

  it('should be defined', () => {
    expect(repository).toBeDefined();
  });

  it('should create permission', async () => {
    const perm = Permission.create({ name: 'admin' });
    prisma.permission.create.mockResolvedValue({
      id: '1',
      name: 'admin',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const result = await repository.create(perm);
    expect(result.name).toBe('admin');
  });

  it('should find by id', async () => {
    prisma.permission.findUnique.mockResolvedValue({
      id: '1',
      name: 'admin',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const result = await repository.findById('1');
    expect(result?.id.toString()).toBe('1');
  });

  it('should return null if findById not found', async () => {
    prisma.permission.findUnique.mockResolvedValue(null);
    const result = await repository.findById('1');
    expect(result).toBeNull();
  });

  it('should find by name', async () => {
    prisma.permission.findUnique.mockResolvedValue({
      id: '1',
      name: 'admin',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const result = await repository.findByName('admin');
    expect(result?.name).toBe('admin');
  });

  it('should return null if findByName not found', async () => {
    prisma.permission.findUnique.mockResolvedValue(null);
    const result = await repository.findByName('admin');
    expect(result).toBeNull();
  });

  it('should find all paginated', async () => {
    prisma.permission.findMany.mockResolvedValue([
      { id: '1', name: 'admin', createdAt: new Date(), updatedAt: new Date() },
    ]);
    prisma.permission.count.mockResolvedValue(1);

    const result = await repository.findAll(1, 10);
    expect(result.items).toHaveLength(1);
    expect(result.total).toBe(1);
    expect(prisma.permission.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
    );
  });

  it('should sort permissions by the requested field', async () => {
    prisma.permission.findMany.mockResolvedValue([]);
    prisma.permission.count.mockResolvedValue(0);

    await repository.findAll(1, 10, { sortBy: 'name', sortOrder: 'asc' });
    expect(prisma.permission.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
    );
  });

  it('should update permission', async () => {
    prisma.permission.update.mockResolvedValue({
      id: '1',
      name: 'updated',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const result = await repository.update('1', { name: 'updated' });
    expect(result.name).toBe('updated');
  });

  it('should map a permission deleted before the update (P2025) to NotFoundError', async () => {
    prisma.permission.update.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('not found', {
        code: 'P2025',
        clientVersion: 'test',
      }),
    );

    await expect(repository.update('1', { description: 'x' })).rejects.toThrow(
      new NotFoundError('Permission not found'),
    );
  });

  it('should find by ids', async () => {
    prisma.permission.findMany.mockResolvedValue([{ id: '1', name: 'admin' }]);
    const result = await repository.findByIds(['1', '2']);
    expect(result).toHaveLength(1);
    expect(prisma.permission.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['1', '2'] } },
    });
  });

  it('should delete the permission inside a locked transaction when unused', async () => {
    prisma.permission.findFirst.mockResolvedValue(null);
    prisma.permission.delete.mockResolvedValue({});

    await expect(repository.deleteIfUnused('1')).resolves.toBe(true);
    expect(prisma.$queryRaw).toHaveBeenCalled();
    expect(prisma.permission.delete).toHaveBeenCalledWith({
      where: { id: '1' },
    });
  });

  it('should keep the permission when it is in use', async () => {
    prisma.permission.findFirst.mockResolvedValue({ id: '1' });

    await expect(repository.deleteIfUnused('1')).resolves.toBe(false);
    expect(prisma.permission.delete).not.toHaveBeenCalled();
  });
});
