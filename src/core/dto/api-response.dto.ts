import { ApiProperty } from '@nestjs/swagger';

export class MetaDto {
  @ApiProperty({ example: '2026-04-04T18:00:00.000Z' })
  timestamp!: string;

  @ApiProperty({ example: '/health' })
  path!: string;

  @ApiProperty({ example: 200 })
  statusCode!: number;

  @ApiProperty({
    required: false,
    example: '4bf92f3577b34da6a3ce929d0e0e4736',
    description: 'The x-correlation-id request header, else the trace ID',
  })
  correlationId?: string;

  @ApiProperty({ example: {} })
  filters: any;

  @ApiProperty({ required: false, example: 1 })
  count?: number;

  @ApiProperty({
    required: false,
    example: false,
    description: 'Success responses only: true when served from the cache',
  })
  cached?: boolean;

  [key: string]: any;
}

export class BaseResponseDto<T> {
  @ApiProperty()
  meta!: MetaDto;

  data!: T;
}

export class ErrorDetailDto {
  @ApiProperty({ example: 400 })
  statusCode!: number;

  @ApiProperty({ example: 'BUSINESS_RULE_ERROR' })
  code!: string;

  @ApiProperty({ example: 'Validation failed' })
  message!: string;

  @ApiProperty({
    nullable: true,
    example: { email: ['Invalid email address'] },
    description: 'Field errors on validation failures, otherwise null',
  })
  details!: any;
}

export class ErrorResponseDto {
  @ApiProperty()
  meta!: MetaDto;

  @ApiProperty()
  error!: ErrorDetailDto;
}
