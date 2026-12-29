import { Injectable } from '@nestjs/common';
import type {
  ListSort,
  PaginatedResult,
} from '@/core/interfaces/paginated-result.interface';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import type {
  RoleRepository,
  RoleSortField,
} from '../../../domain/repositories/role.repository';
import { Role } from '../../../domain/entities/role.entity';
import { Permission } from '@/permissions/domain/entities/permission.entity';

@Injectable()
export class PrismaRoleRepository implements RoleRepository {
  constructor(private readonly prisma: PrismaService) {}

  /* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
  private mapToDomain(data: any): Role {
    const permissions = data.permissions
      ? data.permissions.map((p: any) => new Permission(p))
      : undefined;
    return new Role({ ...data, permissions });
  }
  /* eslint-enable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */

  async create(role: Role): Promise<Role> {
    const data = await this.prisma.role.create({
      data: {
        name: role.name,
        description: role.description,
        permissions: role.permissions
          ? { connect: role.permissions.map(({ id }) => ({ id })) }
          : undefined,
      },
      include: { permissions: true },
    });
    return this.mapToDomain(data);
  }

  async findById(id: string): Promise<Role | null> {
    const data = await this.prisma.role.findUnique({
      where: { id },
      include: { permissions: true },
    });
    return data ? this.mapToDomain(data) : null;
  }

  async findByName(name: string): Promise<Role | null> {
    const data = await this.prisma.role.findUnique({
      where: { name },
      include: { permissions: true },
    });
    return data ? this.mapToDomain(data) : null;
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

  async update(id: string, role: Partial<Role>): Promise<Role> {
    const data = await this.prisma.role.update({
      where: { id },
      data: {
        name: role.name,
        description: role.description,
        permissions: role.permissions
          ? { set: role.permissions.map(({ id }) => ({ id })) }
          : undefined,
      },
      include: { permissions: true },
    });
    return this.mapToDomain(data);
  }

  async deleteIfUnused(id: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      // Row lock: a concurrent assignment needs a key-share lock on this row
      // (foreign key check), so it waits until the delete commits
      await tx.$queryRaw`SELECT 1 FROM "auth"."Role" WHERE "id" = ${id} FOR UPDATE`;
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
