import { Injectable, Inject } from '@nestjs/common';
import type {
  ListSort,
  PaginatedResult,
} from '@/core/interfaces/paginated-result.interface';
import type { Role } from '@/roles/domain/entities/role.entity';
import {
  ROLE_REPOSITORY,
  type RoleRepository,
  type RoleSortField,
} from '@/roles/domain/repositories/role.repository';

@Injectable()
export class GetRolesUseCase {
  constructor(
    @Inject(ROLE_REPOSITORY)
    private readonly roleRepository: RoleRepository,
  ) {}

  execute(
    page: number,
    limit: number,
    sort?: ListSort<RoleSortField>,
  ): Promise<PaginatedResult<Role>> {
    return this.roleRepository.findAll(page, limit, sort);
  }
}
