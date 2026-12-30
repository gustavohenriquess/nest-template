import { Entity } from '@/core/entities/entity';
import { type UniqueEntityId } from '@/core/entities/unique-entity-id';
import { type Permission } from '@/permissions/domain/entities/permission.entity';

export const ADMIN_ROLE_NAME = 'ADMIN';

export interface RoleProps {
  name: string;
  description?: string | null;
  permissions?: Permission[];
  createdAt?: Date;
  updatedAt?: Date;
}

export class Role extends Entity<RoleProps> {
  // Copies only the known fields, so extra input (e.g. permissionIds or a
  // raw Prisma row) never lands on the entity
  static create(
    { name, description, permissions, createdAt, updatedAt }: RoleProps,
    id?: UniqueEntityId,
  ): Role {
    return new Role(
      { name, description, permissions, createdAt, updatedAt },
      id,
    );
  }

  get name(): string {
    return this.props.name;
  }

  get description(): string | null | undefined {
    return this.props.description;
  }

  get permissions(): Permission[] | undefined {
    return this.props.permissions;
  }

  get createdAt(): Date | undefined {
    return this.props.createdAt;
  }

  get updatedAt(): Date | undefined {
    return this.props.updatedAt;
  }
}
