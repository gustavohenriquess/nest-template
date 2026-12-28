import { Injectable, Inject } from '@nestjs/common';
import { CreateRoleDto, RoleResponseDto } from '../../interface/dto/role.dto';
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

  async execute(dto: CreateRoleDto): Promise<RoleResponseDto> {
    const existing = await this.roleRepository.findByName(dto.name);
    if (existing) {
      this.logger.error({ roleName: dto.name }, 'Role already exists');
      throw new ConflictError('Role already exists');
    }
    const permissions = await resolvePermissions(
      this.permissionRepository,
      this.logger,
      dto.permissionIds,
    );
    const created = await this.roleRepository.create(
      new Role({ name: dto.name, description: dto.description, permissions }),
    );
    return new RoleResponseDto(created);
  }
}
