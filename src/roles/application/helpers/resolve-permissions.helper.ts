import { NotFoundError } from '@/core/errors/domain.error';
import type { Permission } from '@/permissions/domain/entities/permission.entity';
import type { PermissionRepository } from '@/permissions/domain/repositories/permission.repository';

/**
 * Loads the permissions to attach to a role, failing if any ID does not exist.
 * Returns undefined when no IDs were sent, meaning "leave permissions as is".
 */
export async function resolvePermissions(
  permissionRepository: PermissionRepository,
  permissionIds?: string[],
): Promise<Permission[] | undefined> {
  if (!permissionIds) {
    return undefined;
  }

  const permissions = await permissionRepository.findByIds(permissionIds);
  const foundIds = new Set(
    permissions.map((permission) => permission.id.toString()),
  );
  const missingIds = permissionIds.filter((id) => !foundIds.has(id));

  if (missingIds.length > 0) {
    throw new NotFoundError(`Permission not found: ${missingIds.join(', ')}`);
  }

  return permissions;
}
