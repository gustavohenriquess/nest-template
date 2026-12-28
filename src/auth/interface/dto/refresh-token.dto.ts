import { z } from 'zod';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { UseZodSchema } from '@/core/decorators/zod.decorator';

export const RefreshTokenSchema = z
  .object({
    refreshToken: z.string().min(1, 'Refresh token inválido').optional(),
  })
  .optional()
  .default({});

@UseZodSchema(RefreshTokenSchema)
export class RefreshTokenDto {
  @ApiPropertyOptional({
    description: 'Optional when the refreshToken cookie is sent',
  })
  refreshToken?: string;
}
