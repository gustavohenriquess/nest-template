import { Injectable, Inject } from '@nestjs/common';
import type { Role } from '../../domain/role.entity';
import { ROLE_REPOSITORY } from '../../domain/role.repository';
import type { RoleRepository } from '../../domain/role.repository';
import { EntityNotFoundError, ConflictError } from '@/core/errors/domain.error';
import { PinoLogger, InjectPinoLogger } from 'nestjs-pino';
import {
  PERMISSION_REPOSITORY,
  type PermissionRepository,
} from '@/permissions/domain/permission.repository';
import { resolvePermissions } from '../helpers/resolve-permissions.helper';
import type { CreateRoleInput } from './create-role.use-case';

export type UpdateRoleInput = Partial<CreateRoleInput>;

@Injectable()
export class UpdateRoleUseCase {
  constructor(
    @Inject(ROLE_REPOSITORY)
    private readonly roleRepository: RoleRepository,
    @Inject(PERMISSION_REPOSITORY)
    private readonly permissionRepository: PermissionRepository,
    @InjectPinoLogger(UpdateRoleUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string, input: UpdateRoleInput): Promise<Role> {
    const role = await this.roleRepository.findById(id);
    if (!role) {
      this.logger.error({ roleId: id }, 'Role not found');
      throw new EntityNotFoundError('Role not found');
    }

    if (input.name && input.name !== role.name) {
      const existing = await this.roleRepository.findByName(input.name);
      if (existing) {
        this.logger.error(
          { roleId: id, roleName: input.name },
          'Role already exists',
        );
        throw new ConflictError('Role already exists');
      }
    }

    const permissions = await resolvePermissions(
      this.permissionRepository,
      this.logger,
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
