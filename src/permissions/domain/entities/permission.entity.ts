import { Entity } from '@/core/entities/entity';
import { type UniqueEntityId } from '@/core/entities/unique-entity-id';

export interface PermissionProps {
  name: string;
  description?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export class Permission extends Entity<PermissionProps> {
  // Copies only the known fields, so extra input (e.g. permissionIds or a
  // raw Prisma row) never lands on the entity
  static create(
    { name, description, createdAt, updatedAt }: PermissionProps,
    id?: UniqueEntityId,
  ): Permission {
    return new Permission({ name, description, createdAt, updatedAt }, id);
  }

  get name(): string {
    return this.props.name;
  }

  get description(): string | null | undefined {
    return this.props.description;
  }

  get createdAt(): Date | undefined {
    return this.props.createdAt;
  }

  get updatedAt(): Date | undefined {
    return this.props.updatedAt;
  }
}
