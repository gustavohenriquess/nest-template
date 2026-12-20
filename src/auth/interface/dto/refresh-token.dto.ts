import { z } from 'zod';
import { UseZodSchema } from '@/core/decorators/zod.decorator';

export const RefreshTokenSchema = z
  .object({
    refreshToken: z.string().min(1, 'Refresh token inválido').optional(),
  })
  .optional()
  .default({});

@UseZodSchema(RefreshTokenSchema)
export class RefreshTokenDto {
  refreshToken?: string;
}
