import type {
  ListSort,
  PaginatedResult,
} from '@/core/interfaces/paginated-result.interface';
import type {
  Permission,
  PermissionProps,
} from '@/permissions/domain/entities/permission.entity';

export const PERMISSION_REPOSITORY = Symbol('PERMISSION_REPOSITORY');

/** Fields a permission list may be sorted by; the first is the default. */
export const PERMISSION_SORT_FIELDS = ['createdAt', 'name'] as const;
export type PermissionSortField = (typeof PERMISSION_SORT_FIELDS)[number];

export interface PermissionRepository {
  create(permission: Permission): Promise<Permission>;
  findById(id: string): Promise<Permission | null>;
  findByName(name: string): Promise<Permission | null>;
  findByIds(ids: string[]): Promise<Permission[]>;
  findAll(
    page: number,
    limit: number,
    sort?: ListSort<PermissionSortField>,
  ): Promise<PaginatedResult<Permission>>;
  update(
    id: string,
    data: Partial<Omit<PermissionProps, 'createdAt' | 'updatedAt'>>,
  ): Promise<Permission>;
  /**
   * Deletes it unless any role or user (soft-deleted included) still holds it.
   * Check and delete run in one locked transaction. Resolves to false when in use.
   */
  deleteIfUnused(id: string): Promise<boolean>;
}
