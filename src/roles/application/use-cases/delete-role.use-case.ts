import { Injectable, Inject } from '@nestjs/common';
import { ROLE_REPOSITORY } from '@/roles/domain/repositories/role.repository';
import type { RoleRepository } from '@/roles/domain/repositories/role.repository';
import { ADMIN_ROLE_NAME } from '@/roles/domain/entities/role.entity';
import {
  BusinessRuleError,
  ConflictError,
  NotFoundError,
} from '@/core/errors/domain.error';

@Injectable()
export class DeleteRoleUseCase {
  constructor(
    @Inject(ROLE_REPOSITORY)
    private readonly roleRepository: RoleRepository,
  ) {}

  async execute(id: string): Promise<void> {
    const role = await this.roleRepository.findById(id);
    if (!role) {
      throw new NotFoundError('Role not found');
    }
    if (role.name === ADMIN_ROLE_NAME) {
      throw new BusinessRuleError('ADMIN role cannot be deleted');
    }
    if (!(await this.roleRepository.deleteIfUnused(id))) {
      throw new ConflictError('Role is in use');
    }
  }
}
