import { Injectable } from '@nestjs/common';
import type {
  ListSort,
  PaginatedResult,
} from '@/core/interfaces/paginated-result.interface';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { rethrowNotFound } from '@/core/infrastructure/persistence/prisma/rethrow-not-found';
import type {
  PermissionRepository,
  PermissionSortField,
} from '@/permissions/domain/repositories/permission.repository';
import { type Permission as PrismaPermission } from '@prisma/client';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import {
  Permission,
  type PermissionProps,
} from '@/permissions/domain/entities/permission.entity';

@Injectable()
export class PrismaPermissionRepository implements PermissionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(permission: Permission): Promise<Permission> {
    const record = await this.prisma.permission.create({
      data: {
        name: permission.name,
        description: permission.description,
      },
    });
    return toPermission(record);
  }

  async findById(id: string): Promise<Permission | null> {
    const record = await this.prisma.permission.findUnique({
      where: { id },
    });
    return record ? toPermission(record) : null;
  }

  async findByName(name: string): Promise<Permission | null> {
    const record = await this.prisma.permission.findUnique({
      where: { name },
    });
    return record ? toPermission(record) : null;
  }

  async findByIds(ids: string[]): Promise<Permission[]> {
    const permissions = await this.prisma.permission.findMany({
      where: { id: { in: ids } },
    });
    return permissions.map(toPermission);
  }

  async findAll(
    page: number,
    limit: number,
    { sortBy, sortOrder }: ListSort<PermissionSortField> = {
      sortBy: 'createdAt',
      sortOrder: 'desc',
    },
  ): Promise<PaginatedResult<Permission>> {
    const skip = (page - 1) * limit;
    const [permissions, total] = await Promise.all([
      this.prisma.permission.findMany({
        skip,
        take: limit,
        // id breaks ties, so pages never overlap or skip rows
        orderBy: [{ [sortBy]: sortOrder }, { id: 'asc' }],
      }),
      this.prisma.permission.count(),
    ]);

    return {
      items: permissions.map(toPermission),
      total,
    };
  }

  async update(
    id: string,
    data: Partial<Omit<PermissionProps, 'createdAt' | 'updatedAt'>>,
  ): Promise<Permission> {
    const record = await this.prisma.permission
      .update({
        where: { id },
        data: {
          name: data.name,
          description: data.description,
        },
      })
      // Deleted between the use case's read and this write
      .catch(rethrowNotFound('Permission not found'));
    return toPermission(record);
  }

  async deleteIfUnused(id: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      // Row lock: a concurrent assignment needs a key-share lock on this row
      // (foreign key check), so it waits until the delete commits
      await tx.$queryRaw`SELECT 1 FROM "auth"."permissions" WHERE "id" = ${id} FOR UPDATE`;
      const inUse = await tx.permission.findFirst({
        where: { id, OR: [{ roles: { some: {} } }, { users: { some: {} } }] },
        select: { id: true },
      });
      if (inUse) {
        return false;
      }
      await tx.permission.delete({ where: { id } });
      return true;
    });
  }
}

function toPermission(record: PrismaPermission): Permission {
  return Permission.create(record, new UniqueEntityId(record.id));
}
