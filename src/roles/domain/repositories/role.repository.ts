import type {
  ListSort,
  PaginatedResult,
} from '@/core/interfaces/paginated-result.interface';
import type { Role, RoleProps } from '@/roles/domain/entities/role.entity';

export const ROLE_REPOSITORY = Symbol('ROLE_REPOSITORY');

/** Fields a role list may be sorted by; the first is the default. */
export const ROLE_SORT_FIELDS = ['createdAt', 'name'] as const;
export type RoleSortField = (typeof ROLE_SORT_FIELDS)[number];

export interface RoleRepository {
  create(role: Role): Promise<Role>;
  findById(id: string): Promise<Role | null>;
  findByName(name: string): Promise<Role | null>;
  findAll(
    page: number,
    limit: number,
    sort?: ListSort<RoleSortField>,
  ): Promise<PaginatedResult<Role>>;
  update(
    id: string,
    data: Partial<Omit<RoleProps, 'createdAt' | 'updatedAt'>>,
  ): Promise<Role>;
  /**
   * Deletes it unless any user (soft-deleted included) still holds the role.
   * Check and delete run in one locked transaction. Resolves to false when in use.
   */
  deleteIfUnused(id: string): Promise<boolean>;
}
