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
  // Length and the other password rules live in PasswordPolicy only, checked
  // before the token is spent
  password: z.string(),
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

  @ApiProperty({
    description:
      'New password, same rules as on user creation (PasswordPolicy); a refused one keeps the token valid',
    example: 'correct horse battery staple',
  })
  password!: string;
}

@UseZodSchema(VerifyEmailSchema)
export class VerifyEmailDto {
  @ApiProperty({ description: 'Token from the e-mail link' })
  token!: string;
}
