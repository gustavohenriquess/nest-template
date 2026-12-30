import { NotFoundError } from '@/core/errors/domain.error';
import type { Permission } from '@/permissions/domain/entities/permission.entity';
import type { PermissionReader } from '@/permissions/application/ports/permission-reader.port';

/**
 * Loads the permissions to attach to a role, failing if any ID does not exist.
 * Returns undefined when no IDs were sent, meaning "leave permissions as is".
 */
export async function resolvePermissions(
  permissionReader: PermissionReader,
  permissionIds?: string[],
): Promise<Permission[] | undefined> {
  if (!permissionIds) {
    return undefined;
  }

  const permissions = await permissionReader.findByIds(permissionIds);
  const foundIds = new Set(
    permissions.map((permission) => permission.id.toString()),
  );
  const missingIds = permissionIds.filter((id) => !foundIds.has(id));

  if (missingIds.length > 0) {
    throw new NotFoundError(`Permission not found: ${missingIds.join(', ')}`);
  }

  return permissions;
}
