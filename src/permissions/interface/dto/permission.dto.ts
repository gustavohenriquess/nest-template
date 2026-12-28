import { z } from 'zod';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { UseZodSchema } from '@/core/decorators/zod.decorator';
import {
  PaginationQueryDto,
  paginationQuerySchema,
} from '@/core/dto/pagination-query.dto';
import {
  PERMISSION_SORT_FIELDS,
  type PermissionSortField,
} from '../../domain/permission.repository';
import { Permission } from '../../domain/permission.entity';

export const createPermissionSchema = z.object({
  name: z.string().min(3).max(255),
  description: z.string().optional().nullable(),
});

export const updatePermissionSchema = createPermissionSchema.partial();

@UseZodSchema(createPermissionSchema)
export class CreatePermissionDto {
  @ApiProperty()
  name!: string;

  @ApiPropertyOptional()
  description?: string;
}

@UseZodSchema(updatePermissionSchema)
export class UpdatePermissionDto {
  @ApiPropertyOptional()
  name?: string;

  @ApiPropertyOptional()
  description?: string;
}

export class PermissionResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiPropertyOptional()
  description?: string | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;

  constructor(permission: Permission) {
    this.id = permission.id;
    this.name = permission.name;
    this.description = permission.description;
    this.createdAt = permission.createdAt!;
    this.updatedAt = permission.updatedAt!;
  }
}

@UseZodSchema(paginationQuerySchema(PERMISSION_SORT_FIELDS))
export class PermissionsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Field to sort by',
    enum: PERMISSION_SORT_FIELDS,
    default: 'createdAt',
  })
  declare sortBy: PermissionSortField;
}
