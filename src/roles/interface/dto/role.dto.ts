import { z } from 'zod';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { UseZodSchema } from '@/core/decorators/zod.decorator';
import { createPaginationQueryDto } from '@/core/dto/pagination-query.dto';
import { ROLE_SORT_FIELDS } from '@/roles/domain/repositories/role.repository';
import { PermissionResponseDto } from '@/permissions/interface/dto/permission.dto';
import { Role } from '@/roles/domain/entities/role.entity';

export const CreateRoleSchema = z.object({
  name: z.string().min(3).max(255),
  description: z.string().optional().nullable(),
  permissionIds: z.array(z.string().uuid()).optional(),
});

export const UpdateRoleSchema = CreateRoleSchema.partial();

@UseZodSchema(CreateRoleSchema)
export class CreateRoleDto {
  @ApiProperty()
  name!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description?: string | null;

  @ApiPropertyOptional({ type: [String] })
  permissionIds?: string[];
}

@UseZodSchema(UpdateRoleSchema)
export class UpdateRoleDto {
  @ApiPropertyOptional()
  name?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description?: string | null;

  @ApiPropertyOptional({ type: [String] })
  permissionIds?: string[];
}

export class RoleResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ type: () => [PermissionResponseDto] })
  permissions?: PermissionResponseDto[];

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;

  constructor(role: Role) {
    this.id = role.id.toString();
    this.name = role.name;
    this.description = role.description ?? null;
    this.createdAt = role.createdAt!;
    this.updatedAt = role.updatedAt!;
    if (role.permissions) {
      this.permissions = role.permissions.map(
        (permission) => new PermissionResponseDto(permission),
      );
    }
  }
}

export class RolesQueryDto extends createPaginationQueryDto(ROLE_SORT_FIELDS) {}
