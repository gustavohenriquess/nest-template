import { type Permission } from '@/permissions/domain/entities/permission.entity';

export const ADMIN_ROLE_NAME = 'ADMIN';

export class Role {
  id!: string;
  name!: string;
  description?: string | null;
  permissions?: Permission[];
  createdAt?: Date;
  updatedAt?: Date;

  // Copies only the known fields, so extra input (e.g. permissionIds or a
  // raw Prisma row) never lands on the entity
  constructor({
    id,
    name,
    description,
    permissions,
    createdAt,
    updatedAt,
  }: Partial<Role>) {
    Object.assign(this, {
      id,
      name,
      description,
      permissions,
      createdAt,
      updatedAt,
    });
  }
}
