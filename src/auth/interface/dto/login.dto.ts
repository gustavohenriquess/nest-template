import { z } from 'zod';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { UseZodSchema } from '@/core/decorators/zod.decorator';

export const LoginSchema = z.object({
  email: z.string().email('E-mail inválido'),
  password: z.string().min(1, 'A senha é obrigatória'),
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
