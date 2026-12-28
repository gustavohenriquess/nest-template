import { Injectable, Inject } from '@nestjs/common';
import { PERMISSION_REPOSITORY } from '../../domain/permission.repository';
import type { PermissionRepository } from '../../domain/permission.repository';
import { Permission } from '../../domain/permission.entity';
import { ConflictError } from '@/core/errors/domain.error';
import { PinoLogger, InjectPinoLogger } from 'nestjs-pino';

export interface CreatePermissionInput {
  name: string;
  description?: string | null;
}

@Injectable()
export class CreatePermissionUseCase {
  constructor(
    @Inject(PERMISSION_REPOSITORY)
    private readonly permissionRepository: PermissionRepository,
    @InjectPinoLogger(CreatePermissionUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: CreatePermissionInput): Promise<Permission> {
    const existing = await this.permissionRepository.findByName(input.name);
    if (existing) {
      this.logger.error(
        { permissionName: input.name },
        'Permission already exists',
      );
      throw new ConflictError('Permission already exists');
    }
    const permission = new Permission({
      name: input.name,
      description: input.description,
    });
    const created = await this.permissionRepository.create(permission);
    return created;
  }
}
