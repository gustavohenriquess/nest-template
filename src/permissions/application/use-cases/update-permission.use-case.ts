import { Injectable, Inject } from '@nestjs/common';
import type { Permission } from '@/permissions/domain/entities/permission.entity';
import { PERMISSION_REPOSITORY } from '@/permissions/domain/repositories/permission.repository';
import type { PermissionRepository } from '@/permissions/domain/repositories/permission.repository';
import { NotFoundError, ConflictError } from '@/core/errors/domain.error';
import type { CreatePermissionInput } from './create-permission.use-case';

export type UpdatePermissionInput = Partial<CreatePermissionInput>;

@Injectable()
export class UpdatePermissionUseCase {
  constructor(
    @Inject(PERMISSION_REPOSITORY)
    private readonly permissionRepository: PermissionRepository,
  ) {}

  async execute(id: string, input: UpdatePermissionInput): Promise<Permission> {
    const permission = await this.permissionRepository.findById(id);
    if (!permission) {
      throw new NotFoundError('Permission not found');
    }

    if (input.name && input.name !== permission.name) {
      const existing = await this.permissionRepository.findByName(input.name);
      if (existing) {
        throw new ConflictError('Permission already exists');
      }
    }

    const updated = await this.permissionRepository.update(id, {
      name: input.name,
      description: input.description,
    });
    return updated;
  }
}
