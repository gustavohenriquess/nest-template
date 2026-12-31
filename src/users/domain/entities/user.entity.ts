import { Entity } from '@/core/entities/entity';
import { type UniqueEntityId } from '@/core/entities/unique-entity-id';
import { Email } from '@/users/domain/value-objects/email';
import { type Role } from '@/roles/domain/entities/role.entity';
import { type Permission } from '@/permissions/domain/entities/permission.entity';

export enum UserStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  PENDING = 'PENDING',
}

export interface UserProps {
  name: string;
  email: Email;
  password?: string;
  avatarUrl?: string | null;
  status: UserStatus;
  emailVerifiedAt?: Date | null;
  // Same Role and Permission as their modules (Users -> Roles -> Permissions)
  roles?: Role[];
  permissions?: Permission[];
  createdAt?: Date;
  updatedAt?: Date;
  deletedAt?: Date | null;
}

export type CreateUserProps = Omit<UserProps, 'email'> & { email: string };

export class User extends Entity<UserProps> {
  // Checks the email; use it for new users. Copies only the known fields, so
  // extra input such as a raw Prisma row or a request body never lands on the
  // entity
  static create(props: CreateUserProps, id?: UniqueEntityId): User {
    return User.build(props, Email.create(props.email), id);
  }

  // Rebuilds a stored user without checking the email (see Email.restore)
  static restore(props: CreateUserProps, id: UniqueEntityId): User {
    return User.build(props, Email.restore(props.email), id);
  }

  private static build(
    {
      name,
      password,
      avatarUrl,
      status,
      emailVerifiedAt,
      roles,
      permissions,
      createdAt,
      updatedAt,
      deletedAt,
    }: CreateUserProps,
    email: Email,
    id?: UniqueEntityId,
  ): User {
    return new User(
      {
        name,
        email,
        password,
        avatarUrl,
        status,
        emailVerifiedAt,
        roles,
        permissions,
        createdAt,
        updatedAt,
        deletedAt,
      },
      id,
    );
  }

  get name(): string {
    return this.props.name;
  }

  get email(): string {
    return this.props.email.value;
  }

  // Loaded only by the login query; never sent in a response
  get password(): string | undefined {
    return this.props.password;
  }

  get avatarUrl(): string | null | undefined {
    return this.props.avatarUrl;
  }

  get status(): UserStatus {
    return this.props.status;
  }

  get emailVerifiedAt(): Date | null | undefined {
    return this.props.emailVerifiedAt;
  }

  get roles(): Role[] | undefined {
    return this.props.roles;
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

  get deletedAt(): Date | null | undefined {
    return this.props.deletedAt;
  }

  get isActive(): boolean {
    return this.status === UserStatus.ACTIVE && !this.deletedAt;
  }
}
