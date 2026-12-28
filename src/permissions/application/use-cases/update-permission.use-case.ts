import { Injectable, Inject } from '@nestjs/common';
import type { Permission } from '../../domain/permission.entity';
import { PERMISSION_REPOSITORY } from '../../domain/permission.repository';
import type { PermissionRepository } from '../../domain/permission.repository';
import { EntityNotFoundError, ConflictError } from '@/core/errors/domain.error';
import { PinoLogger, InjectPinoLogger } from 'nestjs-pino';
import type { CreatePermissionInput } from './create-permission.use-case';

export type UpdatePermissionInput = Partial<CreatePermissionInput>;

@Injectable()
export class UpdatePermissionUseCase {
  constructor(
    @Inject(PERMISSION_REPOSITORY)
    private readonly permissionRepository: PermissionRepository,
    @InjectPinoLogger(UpdatePermissionUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string, input: UpdatePermissionInput): Promise<Permission> {
    const permission = await this.permissionRepository.findById(id);
    if (!permission) {
      this.logger.error({ permissionId: id }, 'Permission not found');
      throw new EntityNotFoundError('Permission not found');
    }

    if (input.name && input.name !== permission.name) {
      const existing = await this.permissionRepository.findByName(input.name);
      if (existing) {
        this.logger.error(
          { permissionId: id, permissionName: input.name },
          'Permission already exists',
        );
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
