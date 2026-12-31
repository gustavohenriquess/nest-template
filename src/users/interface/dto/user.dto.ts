import { z } from 'zod';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { UseZodSchema } from '@/core/decorators/zod.decorator';
import { createPaginationQueryDto } from '@/core/dto/pagination-query.dto';
import { USER_SORT_FIELDS } from '@/users/domain/repositories/user.repository';
import type { User } from '@/users/domain/entities/user.entity';

// Base schema for reuse
export const UserBaseSchema = z.object({
  name: z.string().min(3).max(100),
  // Case-insensitive: stored and compared in lower case (see normalizeEmail)
  email: z.string().trim().toLowerCase().email(),
  avatarUrl: z.string().url().optional().nullable(),
});

// Create User Schema. No status: new users always start PENDING and only
// an explicit update activates them
// Length and the other password rules live in PasswordPolicy only
export const CreateUserSchema = UserBaseSchema.extend({
  password: z.string(),
});

// Update User Schema
export const UpdateUserSchema = UserBaseSchema.partial().extend({
  password: z.string().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'PENDING']).optional(),
});

@UseZodSchema(CreateUserSchema)
export class CreateUserDto {
  @ApiProperty({ description: 'Full name of the user', example: 'John Doe' })
  name!: string;

  @ApiProperty({ description: 'Email address', example: 'john@example.com' })
  email!: string;

  @ApiProperty({
    description:
      'Password: 15 to 64 characters by default (PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH), no composition rules, not your email or name, not found in a known data breach',
    example: 'correct horse battery staple',
  })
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

  @ApiPropertyOptional({
    description: 'New password, same rules as on create',
  })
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

  // Maps the User entity to the response: only these fields, never the hash
  constructor(user: User) {
    this.id = user.id.toString();
    this.name = user.name;
    this.email = user.email;
    this.avatarUrl = user.avatarUrl ?? null;
    this.status = user.status;
    this.createdAt = user.createdAt!;
    this.updatedAt = user.updatedAt!;
  }
}

export class UsersQueryDto extends createPaginationQueryDto(USER_SORT_FIELDS) {}
