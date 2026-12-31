import { z } from 'zod';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { UseZodSchema } from '@/core/decorators/zod.decorator';

export const LogoutAllSchema = z
  .object({
    exceptCurrent: z.boolean().optional().default(false),
  })
  .optional()
  .default({ exceptCurrent: false });

@UseZodSchema(LogoutAllSchema)
export class LogoutAllDto {
  @ApiPropertyOptional({
    description: 'Keep the session making the request',
    default: false,
  })
  exceptCurrent?: boolean;
}
