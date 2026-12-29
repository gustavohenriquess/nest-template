import { Injectable, Inject } from '@nestjs/common';
import type {
  ListSort,
  PaginatedResult,
} from '@/core/interfaces/paginated-result.interface';
import type { Permission } from '@/permissions/domain/entities/permission.entity';
import {
  PERMISSION_REPOSITORY,
  type PermissionRepository,
  type PermissionSortField,
} from '@/permissions/domain/repositories/permission.repository';

@Injectable()
export class GetPermissionsUseCase {
  constructor(
    @Inject(PERMISSION_REPOSITORY)
    private readonly permissionRepository: PermissionRepository,
  ) {}

  execute(
    page: number,
    limit: number,
    sort?: ListSort<PermissionSortField>,
  ): Promise<PaginatedResult<Permission>> {
    return this.permissionRepository.findAll(page, limit, sort);
  }
}
