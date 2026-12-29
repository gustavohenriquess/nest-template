import { Injectable, Inject } from '@nestjs/common';
import type { Permission } from '@/permissions/domain/entities/permission.entity';
import { PERMISSION_REPOSITORY } from '@/permissions/domain/repositories/permission.repository';
import type { PermissionRepository } from '@/permissions/domain/repositories/permission.repository';
import { NotFoundError } from '@/core/errors/domain.error';

@Injectable()
export class GetPermissionUseCase {
  constructor(
    @Inject(PERMISSION_REPOSITORY)
    private readonly permissionRepository: PermissionRepository,
  ) {}

  async execute(id: string): Promise<Permission> {
    const permission = await this.permissionRepository.findById(id);
    if (!permission) {
      throw new NotFoundError('Permission not found');
    }
    return permission;
  }
}
