import type { PaginatedResult } from '@/core/interfaces/paginated-result.interface';
import type { Permission } from './permission.entity';

export const PERMISSION_REPOSITORY = Symbol('PERMISSION_REPOSITORY');

export interface PermissionRepository {
  create(permission: Permission): Promise<Permission>;
  findById(id: string): Promise<Permission | null>;
  findByName(name: string): Promise<Permission | null>;
  findByIds(ids: string[]): Promise<Permission[]>;
  findAll(page: number, limit: number): Promise<PaginatedResult<Permission>>;
  update(id: string, permission: Partial<Permission>): Promise<Permission>;
  /** True when any role or user (soft-deleted included) still holds it. */
  isInUse(id: string): Promise<boolean>;
  delete(id: string): Promise<void>;
}
