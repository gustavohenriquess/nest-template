import type { Permission } from '@/permissions/domain/entities/permission.entity';

export const PERMISSION_READER = Symbol('PERMISSION_READER');

/**
 * What other modules may read from Permissions. Roles attaches permissions
 * through this port; writes stay behind PERMISSION_REPOSITORY, inside the module.
 */
export interface PermissionReader {
  findByIds(ids: string[]): Promise<Permission[]>;
}
