import { Injectable, Inject } from '@nestjs/common';
import type { Role } from '@/roles/domain/entities/role.entity';
import { ROLE_REPOSITORY } from '@/roles/domain/repositories/role.repository';
import type { RoleRepository } from '@/roles/domain/repositories/role.repository';
import { NotFoundError, ConflictError } from '@/core/errors/domain.error';
import {
  PERMISSION_REPOSITORY,
  type PermissionRepository,
} from '@/permissions/domain/repositories/permission.repository';
import { resolvePermissions } from '@/roles/application/helpers/resolve-permissions.helper';
import type { CreateRoleInput } from './create-role.use-case';

export type UpdateRoleInput = Partial<CreateRoleInput>;

@Injectable()
export class UpdateRoleUseCase {
  constructor(
    @Inject(ROLE_REPOSITORY)
    private readonly roleRepository: RoleRepository,
    @Inject(PERMISSION_REPOSITORY)
    private readonly permissionRepository: PermissionRepository,
  ) {}

  async execute(id: string, input: UpdateRoleInput): Promise<Role> {
    const role = await this.roleRepository.findById(id);
    if (!role) {
      throw new NotFoundError('Role not found');
    }

    if (input.name && input.name !== role.name) {
      const existing = await this.roleRepository.findByName(input.name);
      if (existing) {
        throw new ConflictError('Role already exists');
      }
    }

    const permissions = await resolvePermissions(
      this.permissionRepository,
      input.permissionIds,
    );
    const updated = await this.roleRepository.update(id, {
      name: input.name,
      description: input.description,
      permissions,
    });
    return updated;
  }
}
