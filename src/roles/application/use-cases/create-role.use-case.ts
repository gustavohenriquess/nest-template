import { Injectable, Inject } from '@nestjs/common';
import { ROLE_REPOSITORY } from '../../domain/role.repository';
import type { RoleRepository } from '../../domain/role.repository';
import { Role } from '../../domain/role.entity';
import { ConflictError } from '@/core/errors/domain.error';
import { PinoLogger, InjectPinoLogger } from 'nestjs-pino';
import {
  PERMISSION_REPOSITORY,
  type PermissionRepository,
} from '@/permissions/domain/permission.repository';
import { resolvePermissions } from '../helpers/resolve-permissions.helper';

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
    @InjectPinoLogger(CreateRoleUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: CreateRoleInput): Promise<Role> {
    const existing = await this.roleRepository.findByName(input.name);
    if (existing) {
      this.logger.error({ roleName: input.name }, 'Role already exists');
      throw new ConflictError('Role already exists');
    }
    const permissions = await resolvePermissions(
      this.permissionRepository,
      this.logger,
      input.permissionIds,
    );
    const created = await this.roleRepository.create(
      new Role({
        name: input.name,
        description: input.description,
        permissions,
      }),
    );
    return created;
  }
}
