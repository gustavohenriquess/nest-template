import { Injectable, Inject } from '@nestjs/common';
import { ROLE_REPOSITORY } from '../../domain/role.repository';
import type { RoleRepository } from '../../domain/role.repository';
import { ADMIN_ROLE_NAME } from '../../domain/role.entity';
import {
  BusinessRuleError,
  ConflictError,
  EntityNotFoundError,
} from '@/core/errors/domain.error';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

@Injectable()
export class DeleteRoleUseCase {
  constructor(
    @Inject(ROLE_REPOSITORY)
    private readonly roleRepository: RoleRepository,
    @InjectPinoLogger(DeleteRoleUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<void> {
    const role = await this.roleRepository.findById(id);
    if (!role) {
      this.logger.error({ roleId: id }, 'Role not found');
      throw new EntityNotFoundError('Role not found');
    }
    if (role.name === ADMIN_ROLE_NAME) {
      this.logger.error({ roleId: id }, 'ADMIN role cannot be deleted');
      throw new BusinessRuleError('ADMIN role cannot be deleted');
    }
    if (await this.roleRepository.isInUse(id)) {
      this.logger.error({ roleId: id }, 'Role is in use');
      throw new ConflictError('Role is in use');
    }
    await this.roleRepository.delete(id);
  }
}
