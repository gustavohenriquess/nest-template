import { Role } from '@/roles/domain/entities/role.entity';
import { Permission } from '@/permissions/domain/entities/permission.entity';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import {
  type CreateUserProps,
  User as UserEntity,
  UserStatus as UserStatusEnum,
} from '@/users/domain/entities/user.entity';
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import { type PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { PrismaUserRepository } from './prisma-user.repository';
import { Prisma } from '@prisma/client';
import { type UserStatus } from '@/users/domain/entities/user.entity';
import { ConflictError, NotFoundError } from '@/core/errors/domain.error';

// Only the Prisma delegates the repository uses
const createPrismaMock = () => ({
  user: {
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  accountToken: { deleteMany: vi.fn() },
  $transaction: vi.fn(),
});

// A User with defaults for the fields a test does not care about
const testUser = ({
  id = 'user-1',
  ...props
}: Partial<CreateUserProps> & { id?: string } = {}) =>
  UserEntity.create(
    {
      name: 'Test',
      email: 'test@test.com',
      status: UserStatusEnum.ACTIVE,
      ...props,
    },
    new UniqueEntityId(id),
  );

describe('PrismaUserRepository', () => {
  let repository: PrismaUserRepository;
  let prismaService: ReturnType<typeof createPrismaMock>;

  beforeEach(() => {
    prismaService = createPrismaMock();
    repository = new PrismaUserRepository(
      prismaService as unknown as PrismaService,
    );
  });

  const mockPrismaUser = {
    id: '1',
    name: 'Test',
    email: 'test@test.com',
    password: 'hash',
    avatarUrl: null,
    status: 'ACTIVE',
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    roles: [],
  };

  it('should find by id', async () => {
    prismaService.user.findFirst.mockResolvedValue(mockPrismaUser);
    const user = await repository.findById('1');
    expect(user?.name).toBe('Test');
    expect(prismaService.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: '1', deletedAt: null },
        omit: { password: true },
      }),
    );
  });

  it('should load a stored email that the create check would reject', async () => {
    const legacy = { ...mockPrismaUser, email: 'legacy user@example.com' };
    prismaService.user.findFirst.mockResolvedValue(legacy);
    prismaService.user.findMany.mockResolvedValue([legacy]);
    prismaService.user.count.mockResolvedValue(1);

    const found = await repository.findById('1');
    const { items } = await repository.findAll(1, 10);

    expect(found?.email).toBe('legacy user@example.com');
    expect(items[0].email).toBe('legacy user@example.com');
  });

  it('should return null if find by id not found', async () => {
    prismaService.user.findFirst.mockResolvedValue(null);
    const user = await repository.findById('1');
    expect(user).toBeNull();
  });

  it('should find by email with roles and permissions', async () => {
    prismaService.user.findFirst.mockResolvedValue(mockPrismaUser);
    const user = await repository.findWithRolesAndPermissions({
      email: 'test@test.com',
    });
    expect(user?.email).toBe('test@test.com');
    expect(prismaService.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { email: 'test@test.com', deletedAt: null },
        omit: { password: false },
        include: {
          permissions: true,
          roles: { include: { permissions: true } },
        },
      }),
    );
  });

  it('should find the active users with a role or e-mail, with the hash', async () => {
    prismaService.user.findMany.mockResolvedValue([mockPrismaUser]);

    const users = await repository.findActiveByRoleOrEmail(
      'ADMIN',
      'admin@admin.com',
    );

    expect(users.map((user) => user.password)).toEqual(['hash']);
    expect(prismaService.user.findMany).toHaveBeenCalledWith({
      where: {
        status: 'ACTIVE',
        deletedAt: null,
        OR: [
          { email: 'admin@admin.com' },
          { roles: { some: { name: 'ADMIN' } } },
        ],
      },
    });
  });

  it('should map roles and permissions to the Role and Permission entities', async () => {
    const permission = {
      id: 'perm-1',
      name: 'users:read',
      description: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    prismaService.user.findFirst.mockResolvedValue({
      ...mockPrismaUser,
      roles: [
        {
          id: 'role-1',
          name: 'ADMIN',
          description: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          permissions: [permission],
        },
      ],
      permissions: [permission],
    });

    const user = await repository.findWithRolesAndPermissions({
      email: 'test@test.com',
    });

    expect(user?.roles?.[0]).toBeInstanceOf(Role);
    expect(user?.roles?.[0].id.toString()).toBe('role-1');
    expect(user?.roles?.[0].permissions?.[0]).toBeInstanceOf(Permission);
    expect(user?.permissions?.[0].id.toString()).toBe('perm-1');
    expect(user?.permissions?.[0].name).toBe('users:read');
  });

  it('should find by email and handle missing roles', async () => {
    prismaService.user.findFirst.mockResolvedValue({
      ...mockPrismaUser,
      roles: undefined,
    });
    const user = await repository.findWithRolesAndPermissions({
      email: 'test@test.com',
    });
    expect(user?.roles).toBeUndefined();
  });

  it('should return null if find by email is not found', async () => {
    prismaService.user.findFirst.mockResolvedValue(null);
    const user = await repository.findWithRolesAndPermissions({
      email: 'notfound@test.com',
    });
    expect(user).toBeNull();
  });

  it('should find by id with roles and permissions', async () => {
    prismaService.user.findFirst.mockResolvedValue(mockPrismaUser);
    const user = await repository.findWithRolesAndPermissions({ id: '1' });
    expect(user?.id.toString()).toBe('1');
    expect(prismaService.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: '1', deletedAt: null },
        omit: { password: true },
        include: {
          permissions: true,
          roles: { include: { permissions: true } },
        },
      }),
    );
  });

  it('should detect an email in use without filtering soft-deleted users', async () => {
    prismaService.user.findUnique.mockResolvedValue({ id: '1' });
    await expect(repository.existsByEmail('test@test.com')).resolves.toBe(true);
    expect(prismaService.user.findUnique).toHaveBeenCalledWith({
      where: { email: 'test@test.com' },
      select: { id: true },
    });

    prismaService.user.findUnique.mockResolvedValue(null);
    await expect(repository.existsByEmail('free@test.com')).resolves.toBe(
      false,
    );
  });

  it('should create user', async () => {
    prismaService.user.create.mockResolvedValue(mockPrismaUser);
    const data = {
      name: 'Test',
      email: 'test@test.com',
      password: 'hash',
      status: 'ACTIVE' as UserStatus,
    };
    const user = await repository.create(testUser(data));
    expect(user.id.toString()).toBe('1');
    expect(prismaService.user.create).toHaveBeenCalledWith(
      expect.objectContaining({ omit: { password: true } }),
    );
  });

  describe('createWithExternalIdentity', () => {
    const identity = {
      provider: 'google',
      subject: 'sub-1',
      email: 'test@test.com',
      tenantId: null,
    };

    it('should create the user and its identity in one statement, without password', async () => {
      prismaService.user.create.mockResolvedValue({
        ...mockPrismaUser,
        password: null,
      });

      const user = await repository.createWithExternalIdentity(
        testUser(),
        identity,
      );

      expect(user.password).toBeUndefined();
      expect(prismaService.user.create).toHaveBeenCalledWith({
        data: {
          name: 'Test',
          email: 'test@test.com',
          status: 'ACTIVE',
          emailVerifiedAt: null,
          externalIdentities: { create: identity },
        },
        omit: { password: true },
      });
    });

    it('should store the emailVerifiedAt of a proved e-mail', async () => {
      const verifiedAt = new Date('2027-01-01T00:00:00Z');
      prismaService.user.create.mockResolvedValue(mockPrismaUser);

      await repository.createWithExternalIdentity(
        testUser({ emailVerifiedAt: verifiedAt }),
        identity,
      );

      expect(prismaService.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            emailVerifiedAt: verifiedAt,
          }) as unknown,
        }),
      );
    });

    it('should map a taken e-mail or identity to ConflictError', async () => {
      prismaService.user.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Unique', {
          code: 'P2002',
          clientVersion: '1',
        }),
      );

      await expect(
        repository.createWithExternalIdentity(testUser(), identity),
      ).rejects.toBeInstanceOf(ConflictError);
    });

    it('should rethrow other errors', async () => {
      const error = new Error('down');
      prismaService.user.create.mockRejectedValue(error);

      await expect(
        repository.createWithExternalIdentity(testUser(), identity),
      ).rejects.toBe(error);
    });
  });

  it('should map a null password hash to no password', async () => {
    prismaService.user.findFirst.mockResolvedValue({
      ...mockPrismaUser,
      password: null,
    });

    const user = await repository.findWithRolesAndPermissions({
      email: 'test@test.com',
    });

    expect(user?.password).toBeUndefined();
  });

  it('should find all paginated', async () => {
    prismaService.user.findMany.mockResolvedValue([mockPrismaUser]);
    prismaService.user.count.mockResolvedValue(1);

    const result = await repository.findAll(1, 10);
    expect(result.items).toHaveLength(1);
    expect(result.total).toBe(1);
    expect(prismaService.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 0,
        take: 10,
        where: { deletedAt: null },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        omit: { password: true },
      }),
    );
  });

  it('should sort users by the requested field, with id as tiebreaker', async () => {
    prismaService.user.findMany.mockResolvedValue([]);
    prismaService.user.count.mockResolvedValue(0);

    await repository.findAll(1, 10, { sortBy: 'email', sortOrder: 'asc' });
    expect(prismaService.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ email: 'asc' }, { id: 'asc' }],
      }),
    );
  });

  it('should update user', async () => {
    prismaService.user.update.mockResolvedValue({
      ...mockPrismaUser,
      name: 'New',
    });
    const user = await repository.update('1', { name: 'New' });
    expect(user.name).toBe('New');
    expect(prismaService.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: '1', deletedAt: null },
        data: { name: 'New' },
        omit: { password: true },
      }),
    );
  });

  it('should delete the unused account tokens in the same transaction when the e-mail changes', async () => {
    prismaService.user.update.mockReturnValue('update-op');
    prismaService.accountToken.deleteMany.mockReturnValue('tokens-op');
    prismaService.$transaction.mockResolvedValue([
      { ...mockPrismaUser, email: 'new@test.com', emailVerifiedAt: null },
      { count: 2 },
    ]);

    const user = await repository.update('1', {
      email: 'new@test.com',
      emailVerifiedAt: null,
    });

    expect(user.email).toBe('new@test.com');
    expect(prismaService.accountToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: '1', usedAt: null },
    });
    expect(prismaService.$transaction).toHaveBeenCalledWith([
      'update-op',
      'tokens-op',
    ]);
  });

  it('should not touch the account tokens when the e-mail stays', async () => {
    prismaService.user.update.mockResolvedValue(mockPrismaUser);
    await repository.update('1', { name: 'New' });
    expect(prismaService.$transaction).not.toHaveBeenCalled();
    expect(prismaService.accountToken.deleteMany).not.toHaveBeenCalled();
  });

  it('should map a missing user on an e-mail change to NotFoundError', async () => {
    prismaService.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('not found', {
        code: 'P2025',
        clientVersion: 'test',
      }),
    );
    await expect(
      repository.update('1', { email: 'new@test.com', emailVerifiedAt: null }),
    ).rejects.toThrow(NotFoundError);
  });

  it.each([
    [1, true],
    [0, false],
  ])(
    'should replace the hash only while it is the verified one (%i rows)',
    async (count, replaced) => {
      prismaService.user.updateMany.mockResolvedValue({ count });

      await expect(
        repository.replacePasswordHash('1', 'old-hash', 'new-hash'),
      ).resolves.toBe(replaced);
      expect(prismaService.user.updateMany).toHaveBeenCalledWith({
        where: { id: '1', password: 'old-hash', deletedAt: null },
        data: { password: 'new-hash' },
      });
    },
  );

  it('should soft delete user', async () => {
    prismaService.user.update.mockResolvedValue(mockPrismaUser);
    await repository.delete('1');
    expect(prismaService.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: '1', deletedAt: null },
        data: { status: 'INACTIVE', deletedAt: expect.any(Date) },
        omit: { password: true },
      }),
    );
  });

  it('should map a missing (soft-deleted) user on update/delete to NotFoundError', async () => {
    const notFound = new Prisma.PrismaClientKnownRequestError('not found', {
      code: 'P2025',
      clientVersion: 'test',
    });
    prismaService.user.update.mockRejectedValue(notFound);

    await expect(repository.update('1', { name: 'New' })).rejects.toThrow(
      NotFoundError,
    );
    await expect(repository.delete('1')).rejects.toThrow(NotFoundError);
  });

  it('should rethrow other errors on update', async () => {
    prismaService.user.update.mockRejectedValue(new Error('db down'));

    await expect(repository.update('1', { name: 'New' })).rejects.toThrow(
      'db down',
    );
  });

  it('should set emailVerifiedAt once and activate a PENDING user in one transaction', async () => {
    prismaService.user.updateMany
      .mockReturnValueOnce('verify-op')
      .mockReturnValueOnce('activate-op');

    await repository.markEmailVerified('1');

    expect(prismaService.user.updateMany).toHaveBeenNthCalledWith(1, {
      where: { id: '1', deletedAt: null, emailVerifiedAt: null },
      data: { emailVerifiedAt: expect.any(Date) },
    });
    expect(prismaService.user.updateMany).toHaveBeenNthCalledWith(2, {
      where: { id: '1', deletedAt: null, status: 'PENDING' },
      data: { status: 'ACTIVE' },
    });
    expect(prismaService.$transaction).toHaveBeenCalledWith([
      'verify-op',
      'activate-op',
    ]);
  });
});
