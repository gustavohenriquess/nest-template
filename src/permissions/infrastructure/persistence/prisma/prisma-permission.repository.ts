import { Injectable } from '@nestjs/common';
import type {
  ListSort,
  PaginatedResult,
} from '@/core/interfaces/paginated-result.interface';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import type {
  PermissionRepository,
  PermissionSortField,
} from '@/permissions/domain/repositories/permission.repository';
import { Permission } from '@/permissions/domain/entities/permission.entity';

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
    return new Permission(record);
  }

  async findById(id: string): Promise<Permission | null> {
    const record = await this.prisma.permission.findUnique({
      where: { id },
    });
    return record ? new Permission(record) : null;
  }

  async findByName(name: string): Promise<Permission | null> {
    const record = await this.prisma.permission.findUnique({
      where: { name },
    });
    return record ? new Permission(record) : null;
  }

  async findByIds(ids: string[]): Promise<Permission[]> {
    const permissions = await this.prisma.permission.findMany({
      where: { id: { in: ids } },
    });
    return permissions.map((item) => new Permission(item));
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
      items: permissions.map((item) => new Permission(item)),
      total,
    };
  }

  async update(
    id: string,
    permission: Partial<Permission>,
  ): Promise<Permission> {
    const record = await this.prisma.permission.update({
      where: { id },
      data: {
        name: permission.name,
        description: permission.description,
      },
    });
    return new Permission(record);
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
