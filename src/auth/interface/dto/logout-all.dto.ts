import { z } from 'zod';
import { UseZodSchema } from '@/core/decorators/zod.decorator';

export const LogoutAllSchema = z
  .object({
    exceptCurrent: z.boolean().optional().default(false),
  })
  .optional()
  .default({ exceptCurrent: false });

@UseZodSchema(LogoutAllSchema)
export class LogoutAllDto {
  exceptCurrent?: boolean;
}
