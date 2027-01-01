import { Injectable } from '@nestjs/common';
import type {
  Permission as PrismaPermission,
  Role as PrismaRole,
  User as PrismaUser,
} from '@prisma/client';
import type {
  ListSort,
  PaginatedResult,
} from '@/core/interfaces/paginated-result.interface';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { rethrowNotFound } from '@/core/infrastructure/persistence/prisma/rethrow-not-found';
import { rethrowConflict } from '@/core/infrastructure/persistence/prisma/rethrow-conflict';
import type { ExternalIdentityData } from '@/users/domain/entities/external-identity';
import type {
  UpdateUserData,
  UserRepository,
  UserSortField,
} from '@/users/domain/repositories/user.repository';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { User, UserStatus } from '@/users/domain/entities/user.entity';
import { Role } from '@/roles/domain/entities/role.entity';
import { Permission } from '@/permissions/domain/entities/permission.entity';

// Most queries omit the hash; only the login query (by email) loads it
type PrismaUserRecord = Omit<PrismaUser, 'password'> & {
  password?: string | null;
  roles?: (PrismaRole & { permissions?: PrismaPermission[] })[];
  permissions?: PrismaPermission[];
};

@Injectable()
export class PrismaUserRepository implements UserRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(user: User): Promise<User> {
    const created = await this.prisma.user.create({
      data: {
        name: user.name,
        email: user.email,
        password: user.password as string,
        avatarUrl: user.avatarUrl,
        status: user.status,
      },
      omit: { password: true },
    });
    return this.mapToDomain(created);
  }

  async createWithExternalIdentity(
    user: User,
    identity: ExternalIdentityData,
  ): Promise<User> {
    const created = await this.prisma.user
      .create({
        data: {
          name: user.name,
          email: user.email,
          status: user.status,
          emailVerifiedAt: user.emailVerifiedAt ?? null,
          externalIdentities: { create: identity },
        },
        omit: { password: true },
      })
      .catch(rethrowConflict('Email or external identity already in use'));
    return this.mapToDomain(created);
  }

  async findAll(
    page: number,
    limit: number,
    { sortBy, sortOrder }: ListSort<UserSortField> = {
      sortBy: 'createdAt',
      sortOrder: 'desc',
    },
  ): Promise<PaginatedResult<User>> {
    const where = { deletedAt: null };
    const [total, users] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        // id breaks ties, so pages never overlap or skip rows
        orderBy: [{ [sortBy]: sortOrder }, { id: 'asc' }],
        omit: { password: true },
      }),
    ]);
    return { items: users.map((user) => this.mapToDomain(user)), total };
  }

  async findById(id: string): Promise<User | null> {
    // Only the login query needs the hash
    const user = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      omit: { password: true },
    });
    return user ? this.mapToDomain(user) : null;
  }

  async findWithRolesAndPermissions(
    where: { id: string } | { email: string },
  ): Promise<User | null> {
    const prismaUser = await this.prisma.user.findFirst({
      where: { ...where, deletedAt: null },
      // Only the login (by email) verifies the password
      omit: { password: 'id' in where },
      include: {
        roles: {
          include: {
            permissions: true,
          },
        },
        permissions: true,
      },
    });

    if (!prismaUser) {
      return null;
    }

    return this.mapToDomain(prismaUser);
  }

  async findActiveByRoleOrEmail(
    roleName: string,
    email: string,
  ): Promise<User[]> {
    const users = await this.prisma.user.findMany({
      where: {
        status: 'ACTIVE',
        deletedAt: null,
        OR: [{ email }, { roles: { some: { name: roleName } } }],
      },
    });
    return users.map((user) => this.mapToDomain(user));
  }

  async existsByEmail(email: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    return user !== null;
  }

  async update(id: string, user: UpdateUserData): Promise<User> {
    const update = this.prisma.user.update({
      where: { id, deletedAt: null },
      data: {
        name: user.name,
        email: user.email,
        password: user.password,
        avatarUrl: user.avatarUrl,
        status: user.status,
        emailVerifiedAt: user.emailVerifiedAt,
      },
      omit: { password: true },
    });
    // A new e-mail (emailVerifiedAt: null) voids the reset and verification
    // links sent to the old one, in the same transaction
    const updated = await (
      user.emailVerifiedAt === null
        ? this.prisma
            .$transaction([
              update,
              this.prisma.accountToken.deleteMany({
                where: { userId: id, usedAt: null },
              }),
            ])
            .then(([row]) => row)
        : update
    ).catch(rethrowNotFound('User not found'));
    return this.mapToDomain(updated);
  }

  async markEmailVerified(id: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.user.updateMany({
        where: { id, deletedAt: null, emailVerifiedAt: null },
        data: { emailVerifiedAt: new Date() },
      }),
      this.prisma.user.updateMany({
        where: { id, deletedAt: null, status: 'PENDING' },
        data: { status: 'ACTIVE' },
      }),
    ]);
  }

  async replacePasswordHash(
    id: string,
    currentHash: string,
    newHash: string,
  ): Promise<boolean> {
    const { count } = await this.prisma.user.updateMany({
      where: { id, password: currentHash, deletedAt: null },
      data: { password: newHash },
    });
    return count > 0;
  }

  async delete(id: string): Promise<void> {
    await this.prisma.user
      .update({
        where: { id, deletedAt: null },
        data: {
          status: 'INACTIVE',
          deletedAt: new Date(),
        },
        omit: { password: true },
      })
      .catch(rethrowNotFound('User not found'));
  }

  private mapToDomain(prismaUser: PrismaUserRecord): User {
    return User.restore(
      {
        name: prismaUser.name,
        email: prismaUser.email,
        password: prismaUser.password ?? undefined,
        avatarUrl: prismaUser.avatarUrl,
        status: prismaUser.status as UserStatus,
        emailVerifiedAt: prismaUser.emailVerifiedAt,
        roles: prismaUser.roles?.map((role) =>
          Role.create(
            { ...role, permissions: role.permissions?.map(toPermission) },
            new UniqueEntityId(role.id),
          ),
        ),
        permissions: prismaUser.permissions?.map(toPermission),
        createdAt: prismaUser.createdAt,
        updatedAt: prismaUser.updatedAt,
        deletedAt: prismaUser.deletedAt,
      },
      new UniqueEntityId(prismaUser.id),
    );
  }
}

function toPermission(permission: PrismaPermission): Permission {
  return Permission.create(permission, new UniqueEntityId(permission.id));
}
