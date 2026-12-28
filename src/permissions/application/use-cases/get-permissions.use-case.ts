import { Injectable, Inject } from '@nestjs/common';
import type { PaginatedResult } from '@/core/interfaces/paginated-result.interface';
import type { Permission } from '../../domain/permission.entity';
import {
  PERMISSION_REPOSITORY,
  type PermissionRepository,
} from '../../domain/permission.repository';

@Injectable()
export class GetPermissionsUseCase {
  constructor(
    @Inject(PERMISSION_REPOSITORY)
    private readonly permissionRepository: PermissionRepository,
  ) {}

  execute(page: number, limit: number): Promise<PaginatedResult<Permission>> {
    return this.permissionRepository.findAll(page, limit);
  }
}
