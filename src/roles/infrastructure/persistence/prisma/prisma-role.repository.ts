import { Injectable } from '@nestjs/common';
import type {
  Permission as PrismaPermission,
  Role as PrismaRole,
} from '@prisma/client';
import type {
  ListSort,
  PaginatedResult,
} from '@/core/interfaces/paginated-result.interface';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { rethrowNotFound } from '@/core/infrastructure/persistence/prisma/rethrow-not-found';
import type {
  RoleRepository,
  RoleSortField,
} from '@/roles/domain/repositories/role.repository';
import { Role, type RoleProps } from '@/roles/domain/entities/role.entity';
import { Permission } from '@/permissions/domain/entities/permission.entity';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';

@Injectable()
export class PrismaRoleRepository implements RoleRepository {
  constructor(private readonly prisma: PrismaService) {}

  private mapToDomain(
    record: PrismaRole & { permissions?: PrismaPermission[] },
  ): Role {
    const permissions = record.permissions?.map((permission) =>
      Permission.create(permission, new UniqueEntityId(permission.id)),
    );
    return Role.create(
      { ...record, permissions },
      new UniqueEntityId(record.id),
    );
  }

  async create(role: Role): Promise<Role> {
    const record = await this.prisma.role.create({
      data: {
        name: role.name,
        description: role.description,
        permissions: role.permissions
          ? {
              connect: role.permissions.map(({ id }) => ({
                id: id.toString(),
              })),
            }
          : undefined,
      },
      include: { permissions: true },
    });
    return this.mapToDomain(record);
  }

  async findById(id: string): Promise<Role | null> {
    const record = await this.prisma.role.findUnique({
      where: { id },
      include: { permissions: true },
    });
    return record ? this.mapToDomain(record) : null;
  }

  async findByName(name: string): Promise<Role | null> {
    const record = await this.prisma.role.findUnique({
      where: { name },
      include: { permissions: true },
    });
    return record ? this.mapToDomain(record) : null;
  }

  async findAll(
    page: number,
    limit: number,
    { sortBy, sortOrder }: ListSort<RoleSortField> = {
      sortBy: 'createdAt',
      sortOrder: 'desc',
    },
  ): Promise<PaginatedResult<Role>> {
    const skip = (page - 1) * limit;
    const [roles, total] = await Promise.all([
      this.prisma.role.findMany({
        skip,
        take: limit,
        // id breaks ties, so pages never overlap or skip rows
        orderBy: [{ [sortBy]: sortOrder }, { id: 'asc' }],
        include: { permissions: true },
      }),
      this.prisma.role.count(),
    ]);

    return {
      items: roles.map((item) => this.mapToDomain(item)),
      total,
    };
  }

  async update(
    id: string,
    data: Partial<Omit<RoleProps, 'createdAt' | 'updatedAt'>>,
  ): Promise<Role> {
    const record = await this.prisma.role
      .update({
        where: { id },
        data: {
          name: data.name,
          description: data.description,
          permissions: data.permissions
            ? {
                set: data.permissions.map(({ id }) => ({ id: id.toString() })),
              }
            : undefined,
        },
        include: { permissions: true },
      })
      // Deleted between the use case's read and this write
      .catch(rethrowNotFound('Role not found'));
    return this.mapToDomain(record);
  }

  async deleteIfUnused(id: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      // Row lock: a concurrent assignment needs a key-share lock on this row
      // (foreign key check), so it waits until the delete commits
      await tx.$queryRaw`SELECT 1 FROM "auth"."roles" WHERE "id" = ${id} FOR UPDATE`;
      const inUse = await tx.role.findFirst({
        where: { id, users: { some: {} } },
        select: { id: true },
      });
      if (inUse) {
        return false;
      }
      await tx.role.delete({ where: { id } });
      return true;
    });
  }
}
