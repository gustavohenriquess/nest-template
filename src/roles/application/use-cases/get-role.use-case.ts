import { Injectable, Inject } from '@nestjs/common';
import type { Role } from '@/roles/domain/entities/role.entity';
import { ROLE_REPOSITORY } from '@/roles/domain/repositories/role.repository';
import type { RoleRepository } from '@/roles/domain/repositories/role.repository';
import { NotFoundError } from '@/core/errors/domain.error';
@Injectable()
export class GetRoleUseCase {
  constructor(
    @Inject(ROLE_REPOSITORY)
    private readonly roleRepository: RoleRepository,
  ) {}

  async execute(id: string): Promise<Role> {
    const role = await this.roleRepository.findById(id);
    if (!role) {
      throw new NotFoundError('Role not found');
    }
    return role;
  }
}
