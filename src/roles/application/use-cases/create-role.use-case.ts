import { Injectable, Inject } from '@nestjs/common';
import { ROLE_REPOSITORY } from '@/roles/domain/repositories/role.repository';
import type { RoleRepository } from '@/roles/domain/repositories/role.repository';
import { Role } from '@/roles/domain/entities/role.entity';
import { ConflictError } from '@/core/errors/domain.error';
import {
  PERMISSION_REPOSITORY,
  type PermissionRepository,
} from '@/permissions/domain/repositories/permission.repository';
import { resolvePermissions } from '@/roles/application/helpers/resolve-permissions.helper';

export interface CreateRoleInput {
  name: string;
  description?: string | null;
  permissionIds?: string[];
}

@Injectable()
export class CreateRoleUseCase {
  constructor(
    @Inject(ROLE_REPOSITORY)
    private readonly roleRepository: RoleRepository,
    @Inject(PERMISSION_REPOSITORY)
    private readonly permissionRepository: PermissionRepository,
  ) {}

  async execute(input: CreateRoleInput): Promise<Role> {
    const existing = await this.roleRepository.findByName(input.name);
    if (existing) {
      throw new ConflictError('Role already exists');
    }
    const permissions = await resolvePermissions(
      this.permissionRepository,
      input.permissionIds,
    );
    const created = await this.roleRepository.create(
      Role.create({
        name: input.name,
        description: input.description,
        permissions,
      }),
    );
    return created;
  }
}
