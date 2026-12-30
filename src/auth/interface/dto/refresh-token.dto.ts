import { z } from 'zod';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { UseZodSchema } from '@/core/decorators/zod.decorator';

export const RefreshTokenSchema = z
  .object({
    refreshToken: z.string().min(1, 'Invalid refresh token').optional(),
  })
  .optional()
  .default({});

@UseZodSchema(RefreshTokenSchema)
export class RefreshTokenDto {
  @ApiPropertyOptional({
    description:
      'Read only when AUTH_REFRESH_TOKEN_IN_BODY=true (clients without cookies); otherwise ignored in favour of the refreshToken cookie',
  })
  refreshToken?: string;
}
