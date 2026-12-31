import { z } from 'zod';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { UseZodSchema } from '@/core/decorators/zod.decorator';

export const LoginSchema = z.object({
  // No format check: a stored email outside z.email() (accepted by the Email
  // VO) must still log in; an unknown one fails as invalid credentials.
  // Lower case, as e-mails are stored (case-insensitive)
  email: z.string().trim().toLowerCase().min(1, 'Email is required'),
  password: z.string().min(1, 'Password is required'),
  deviceName: z.string().trim().min(1).max(100).optional(),
});

@UseZodSchema(LoginSchema)
export class LoginDto {
  @ApiProperty({ example: 'admin@admin.com' })
  email!: string;

  @ApiProperty({ example: 'StrongPass123!' })
  password!: string;

  @ApiPropertyOptional({
    description: 'Falls back to the x-device-name header',
    maxLength: 100,
  })
  deviceName?: string;
}
