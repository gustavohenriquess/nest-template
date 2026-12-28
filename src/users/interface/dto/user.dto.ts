import { z } from 'zod';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { UseZodSchema } from '@/core/decorators/zod.decorator';
import {
  PaginationQueryDto,
  paginationQuerySchema,
} from '@/core/dto/pagination-query.dto';
import {
  USER_SORT_FIELDS,
  type UserSortField,
} from '../../domain/user.repository';

// Base schema for reuse
export const UserBaseSchema = z.object({
  name: z.string().min(3).max(100),
  email: z.string().email(),
  avatarUrl: z.string().url().optional().nullable(),
});

// Create User Schema. No status: new users always start PENDING and only
// an explicit update activates them
export const CreateUserSchema = UserBaseSchema.extend({
  password: z.string().min(8),
});

// Update User Schema
export const UpdateUserSchema = UserBaseSchema.partial().extend({
  password: z.string().min(8).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'PENDING']).optional(),
});

@UseZodSchema(CreateUserSchema)
export class CreateUserDto {
  @ApiProperty({ description: 'Full name of the user', example: 'John Doe' })
  name!: string;

  @ApiProperty({ description: 'Email address', example: 'john@example.com' })
  email!: string;

  @ApiProperty({ description: 'Strong password', example: 'StrongPass123!' })
  password!: string;

  @ApiPropertyOptional({
    description: 'Avatar URL',
    type: String,
    nullable: true,
  })
  avatarUrl?: string | null;
}

@UseZodSchema(UpdateUserSchema)
export class UpdateUserDto {
  @ApiPropertyOptional({ description: 'Full name of the user' })
  name?: string;

  @ApiPropertyOptional({ description: 'Email address' })
  email?: string;

  @ApiPropertyOptional({
    description: 'Avatar URL (null clears it)',
    type: String,
    nullable: true,
  })
  avatarUrl?: string | null;

  @ApiPropertyOptional({
    description: 'User status',
    enum: ['ACTIVE', 'INACTIVE', 'PENDING'],
  })
  status?: 'ACTIVE' | 'INACTIVE' | 'PENDING';

  @ApiPropertyOptional({ description: 'New password' })
  password?: string;
}

export class UserResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty({ type: String, nullable: true })
  avatarUrl!: string | null;

  @ApiProperty({ enum: ['ACTIVE', 'INACTIVE', 'PENDING'] })
  status!: string;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;

  // Constructor to map User entity to DTO and remove sensitive info
  constructor(partial: Partial<UserResponseDto>) {
    this.id = partial.id!;
    this.name = partial.name!;
    this.email = partial.email!;
    this.avatarUrl = partial.avatarUrl ?? null;
    this.status = partial.status!;
    this.createdAt = partial.createdAt!;
    this.updatedAt = partial.updatedAt!;
  }
}

@UseZodSchema(paginationQuerySchema(USER_SORT_FIELDS))
export class UsersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Field to sort by',
    enum: USER_SORT_FIELDS,
    default: 'createdAt',
  })
  declare sortBy: UserSortField;
}
