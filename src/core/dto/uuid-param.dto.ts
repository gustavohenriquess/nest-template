import { z } from 'zod';
import { ApiProperty } from '@nestjs/swagger';
import { UseZodSchema } from '@/core/decorators/zod.decorator';

export const UuidParamSchema = z.object({
  id: z.uuid(),
});

@UseZodSchema(UuidParamSchema)
export class UuidParamDto {
  @ApiProperty({ description: 'Resource ID', format: 'uuid' })
  id!: string;
}
