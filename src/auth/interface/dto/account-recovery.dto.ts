import { z } from 'zod';
import { ApiProperty } from '@nestjs/swagger';
import { UseZodSchema } from '@/core/decorators/zod.decorator';

// No format check, as in LoginSchema: an unknown e-mail gets the same answer
export const AccountEmailSchema = z.object({
  email: z.string().trim().toLowerCase().min(1).max(254),
});

const tokenSchema = z
  .string()
  .regex(/^[0-9a-f]{64}$/, 'Invalid or expired token');

export const ResetPasswordSchema = z.object({
  token: tokenSchema,
  // Same rule as CreateUserSchema
  password: z.string().min(8),
});

export const VerifyEmailSchema = z.object({ token: tokenSchema });

@UseZodSchema(AccountEmailSchema)
export class AccountEmailDto {
  @ApiProperty({ example: 'john@example.com' })
  email!: string;
}

@UseZodSchema(ResetPasswordSchema)
export class ResetPasswordDto {
  @ApiProperty({ description: 'Token from the e-mail link' })
  token!: string;

  @ApiProperty({ example: 'StrongPass123!', minLength: 8 })
  password!: string;
}

@UseZodSchema(VerifyEmailSchema)
export class VerifyEmailDto {
  @ApiProperty({ description: 'Token from the e-mail link' })
  token!: string;
}
