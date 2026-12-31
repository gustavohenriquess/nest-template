import { z } from 'zod';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { UseZodSchema } from '@/core/decorators/zod.decorator';
import { createPaginationQueryDto } from '@/core/dto/pagination-query.dto';
import { PERMISSION_SORT_FIELDS } from '@/permissions/domain/repositories/permission.repository';
import { Permission } from '@/permissions/domain/entities/permission.entity';

export const CreatePermissionSchema = z.object({
  name: z.string().min(3).max(255),
  description: z.string().optional().nullable(),
});

export const UpdatePermissionSchema = CreatePermissionSchema.partial();

@UseZodSchema(CreatePermissionSchema)
export class CreatePermissionDto {
  @ApiProperty()
  name!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description?: string | null;
}

@UseZodSchema(UpdatePermissionSchema)
export class UpdatePermissionDto {
  @ApiPropertyOptional()
  name?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description?: string | null;
}

export class PermissionResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;

  constructor(permission: Permission) {
    this.id = permission.id.toString();
    this.name = permission.name;
    this.description = permission.description ?? null;
    this.createdAt = permission.createdAt!;
    this.updatedAt = permission.updatedAt!;
  }
}

export class PermissionsQueryDto extends createPaginationQueryDto(
  PERMISSION_SORT_FIELDS,
) {}
