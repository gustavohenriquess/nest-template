import { Injectable, Inject } from '@nestjs/common';
import type { Role } from '../../domain/role.entity';
import { ROLE_REPOSITORY } from '../../domain/role.repository';
import type { RoleRepository } from '../../domain/role.repository';
import { EntityNotFoundError } from '@/core/errors/domain.error';
import { PinoLogger, InjectPinoLogger } from 'nestjs-pino';
@Injectable()
export class GetRoleUseCase {
  constructor(
    @Inject(ROLE_REPOSITORY)
    private readonly roleRepository: RoleRepository,
    @InjectPinoLogger(GetRoleUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<Role> {
    const role = await this.roleRepository.findById(id);
    if (!role) {
      this.logger.error({ roleId: id }, 'Role not found');
      throw new EntityNotFoundError('Role not found');
    }
    return role;
  }
}
