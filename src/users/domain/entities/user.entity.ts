export enum UserStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  PENDING = 'PENDING',
}

export interface UserRole {
  id: string;
  name: string;
  description?: string | null;
  permissions?: UserPermission[];
}

export interface UserPermission {
  id: string;
  name: string;
  description?: string | null;
}

export class User {
  id!: string;
  name!: string;
  email!: string;
  password?: string;
  avatarUrl?: string | null;
  status!: UserStatus;
  roles?: UserRole[];
  permissions?: UserPermission[];
  createdAt?: Date;
  updatedAt?: Date;
  deletedAt?: Date | null;

  // Copies only the known fields (like Role and Permission), so extra input
  // such as a raw Prisma row or a request body never lands on the entity
  constructor({
    id,
    name,
    email,
    password,
    avatarUrl,
    status,
    roles,
    permissions,
    createdAt,
    updatedAt,
    deletedAt,
  }: Partial<User>) {
    Object.assign(this, {
      id,
      name,
      email,
      password,
      avatarUrl,
      status,
      roles,
      permissions,
      createdAt,
      updatedAt,
      deletedAt,
    });
  }

  get isActive(): boolean {
    return this.status === UserStatus.ACTIVE && !this.deletedAt;
  }
}
