import { z } from 'zod';
import { ApiProperty } from '@nestjs/swagger';
import { UseZodSchema } from '@/core/decorators/zod.decorator';

export const SessionIdParamSchema = z.object({
  sessionId: z.uuid(),
});

@UseZodSchema(SessionIdParamSchema)
export class SessionIdParamDto {
  @ApiProperty({ description: 'Session ID', format: 'uuid' })
  sessionId!: string;
}
