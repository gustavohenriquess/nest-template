import type { PaginatedResult } from '@/core/interfaces/paginated-result.interface';
import type { Role } from './role.entity';

export const ROLE_REPOSITORY = Symbol('ROLE_REPOSITORY');

export interface RoleRepository {
  create(role: Role): Promise<Role>;
  findById(id: string): Promise<Role | null>;
  findByName(name: string): Promise<Role | null>;
  findAll(page: number, limit: number): Promise<PaginatedResult<Role>>;
  update(id: string, role: Partial<Role>): Promise<Role>;
  /**
   * Deletes it unless any user (soft-deleted included) still holds the role.
   * Check and delete run in one locked transaction. Resolves to false when in use.
   */
  deleteIfUnused(id: string): Promise<boolean>;
}
