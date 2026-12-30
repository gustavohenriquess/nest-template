import { Inject, Injectable } from '@nestjs/common';
import {
  PERMISSION_REPOSITORY,
  type PermissionRepository,
} from '@/permissions/domain/repositories/permission.repository';
import type { Permission } from '@/permissions/domain/entities/permission.entity';
import type { PermissionReader } from '@/permissions/application/ports/permission-reader.port';

@Injectable()
export class PermissionReaderService implements PermissionReader {
  constructor(
    @Inject(PERMISSION_REPOSITORY)
    private readonly permissionRepository: PermissionRepository,
  ) {}

  findByIds(ids: string[]): Promise<Permission[]> {
    return this.permissionRepository.findByIds(ids);
  }
}
