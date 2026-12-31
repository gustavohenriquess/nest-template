import { Module } from '@nestjs/common';
import { PermissionsController } from './interface/controllers/permissions.controller';
import { CreatePermissionUseCase } from './application/use-cases/create-permission.use-case';
import { GetPermissionsUseCase } from './application/use-cases/get-permissions.use-case';
import { GetPermissionUseCase } from './application/use-cases/get-permission.use-case';
import { UpdatePermissionUseCase } from './application/use-cases/update-permission.use-case';
import { DeletePermissionUseCase } from './application/use-cases/delete-permission.use-case';
import { PrismaPermissionRepository } from './infrastructure/persistence/prisma/prisma-permission.repository';
import { PERMISSION_REPOSITORY } from './domain/repositories/permission.repository';
import { PERMISSION_READER } from './application/ports/permission-reader.port';
import { PermissionReaderService } from './application/ports/permission-reader.service';

@Module({
  controllers: [PermissionsController],
  providers: [
    {
      provide: PERMISSION_REPOSITORY,
      useClass: PrismaPermissionRepository,
    },
    // Roles gets only the reader port, not the whole repository
    { provide: PERMISSION_READER, useClass: PermissionReaderService },
    CreatePermissionUseCase,
    GetPermissionsUseCase,
    GetPermissionUseCase,
    UpdatePermissionUseCase,
    DeletePermissionUseCase,
  ],
  exports: [PERMISSION_READER],
})
export class PermissionsModule {}
