import { Injectable, Inject } from '@nestjs/common';
import type { PaginatedResult } from '@/core/interfaces/paginated-result.interface';
import type { Role } from '../../domain/role.entity';
import {
  ROLE_REPOSITORY,
  type RoleRepository,
} from '../../domain/role.repository';

@Injectable()
export class GetRolesUseCase {
  constructor(
    @Inject(ROLE_REPOSITORY)
    private readonly roleRepository: RoleRepository,
  ) {}

  execute(page: number, limit: number): Promise<PaginatedResult<Role>> {
    return this.roleRepository.findAll(page, limit);
  }
}
