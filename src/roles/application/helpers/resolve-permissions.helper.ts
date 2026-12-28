import type { PinoLogger } from 'nestjs-pino';
import { EntityNotFoundError } from '@/core/errors/domain.error';
import type { Permission } from '@/permissions/domain/permission.entity';
import type { PermissionRepository } from '@/permissions/domain/permission.repository';

/**
 * Loads the permissions to attach to a role, failing if any ID does not exist.
 * Returns undefined when no IDs were sent, meaning "leave permissions as is".
 */
export async function resolvePermissions(
  permissionRepository: PermissionRepository,
  logger: PinoLogger,
  permissionIds?: string[],
): Promise<Permission[] | undefined> {
  if (!permissionIds) {
    return undefined;
  }

  const permissions = await permissionRepository.findByIds(permissionIds);
  const foundIds = new Set(permissions.map((permission) => permission.id));
  const missingIds = permissionIds.filter((id) => !foundIds.has(id));

  if (missingIds.length > 0) {
    logger.error({ missingIds }, 'Permission not found');
    throw new EntityNotFoundError(
      `Permission not found: ${missingIds.join(', ')}`,
    );
  }

  return permissions;
}
