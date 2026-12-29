import { Injectable, Inject } from '@nestjs/common';
import { PERMISSION_REPOSITORY } from '@/permissions/domain/repositories/permission.repository';
import type { PermissionRepository } from '@/permissions/domain/repositories/permission.repository';
import { ConflictError, NotFoundError } from '@/core/errors/domain.error';

@Injectable()
export class DeletePermissionUseCase {
  constructor(
    @Inject(PERMISSION_REPOSITORY)
    private readonly permissionRepository: PermissionRepository,
  ) {}

  async execute(id: string): Promise<void> {
    const permission = await this.permissionRepository.findById(id);
    if (!permission) {
      throw new NotFoundError('Permission not found');
    }
    if (!(await this.permissionRepository.deleteIfUnused(id))) {
      throw new ConflictError('Permission is in use');
    }
  }
}
