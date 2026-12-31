import { Injectable, Inject } from '@nestjs/common';
import { PERMISSION_REPOSITORY } from '@/permissions/domain/repositories/permission.repository';
import type { PermissionRepository } from '@/permissions/domain/repositories/permission.repository';
import { Permission } from '@/permissions/domain/entities/permission.entity';
import { ConflictError } from '@/core/errors/domain.error';

export interface CreatePermissionInput {
  name: string;
  description?: string | null;
}

@Injectable()
export class CreatePermissionUseCase {
  constructor(
    @Inject(PERMISSION_REPOSITORY)
    private readonly permissionRepository: PermissionRepository,
  ) {}

  async execute(input: CreatePermissionInput): Promise<Permission> {
    const existing = await this.permissionRepository.findByName(input.name);
    if (existing) {
      throw new ConflictError('Permission already exists');
    }
    const permission = Permission.create({
      name: input.name,
      description: input.description,
    });
    const created = await this.permissionRepository.create(permission);
    return created;
  }
}
