import { Injectable, Inject } from '@nestjs/common';
import { PERMISSION_REPOSITORY } from '../../domain/permission.repository';
import type { PermissionRepository } from '../../domain/permission.repository';
import { ConflictError, EntityNotFoundError } from '@/core/errors/domain.error';
import { PinoLogger, InjectPinoLogger } from 'nestjs-pino';

@Injectable()
export class DeletePermissionUseCase {
  constructor(
    @Inject(PERMISSION_REPOSITORY)
    private readonly permissionRepository: PermissionRepository,
    @InjectPinoLogger(DeletePermissionUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<void> {
    const permission = await this.permissionRepository.findById(id);
    if (!permission) {
      this.logger.error({ permissionId: id }, 'Permission not found');
      throw new EntityNotFoundError('Permission not found');
    }
    if (await this.permissionRepository.isInUse(id)) {
      this.logger.error({ permissionId: id }, 'Permission is in use');
      throw new ConflictError('Permission is in use');
    }
    await this.permissionRepository.delete(id);
  }
}
