import { z } from 'zod';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { UseZodSchema } from '@/core/decorators/zod.decorator';

/**
 * Pagination schema whose `sortBy` only accepts the resource whitelist
 * (anything else is a 400). The first field is the default sort.
 */
export const createPaginationQuerySchema = <F extends string>(
  sortFields: readonly [F, ...F[]],
) =>
  z.object({
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(100).default(10),
    sortBy: z.enum(sortFields).default(sortFields[0]),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  });

export const PaginationQuerySchema = createPaginationQuerySchema(['createdAt']);

@UseZodSchema(PaginationQuerySchema)
export class PaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Page number (starts at 1)',
    default: 1,
    minimum: 1,
    type: Number,
  })
  page!: number;

  @ApiPropertyOptional({
    description: 'Number of items per page (max 100)',
    default: 10,
    minimum: 1,
    maximum: 100,
    type: Number,
  })
  limit!: number;

  @ApiPropertyOptional({
    description: 'Field to sort by',
    enum: ['createdAt'],
    default: 'createdAt',
  })
  sortBy!: string;

  @ApiPropertyOptional({
    description: 'Sort order (asc or desc)',
    enum: ['asc', 'desc'],
    default: 'desc',
  })
  sortOrder!: 'asc' | 'desc';
}

/**
 * Query DTO of a resource list: the shared pagination plus its `sortBy`
 * whitelist (first field is the default). Usage:
 * `export class UsersQueryDto extends createPaginationQueryDto(USER_SORT_FIELDS) {}`
 */
export function createPaginationQueryDto<F extends string>(
  sortFields: readonly [F, ...F[]],
) {
  @UseZodSchema(createPaginationQuerySchema(sortFields))
  class ResourcePaginationQueryDto extends PaginationQueryDto {
    @ApiPropertyOptional({
      description: 'Field to sort by',
      enum: sortFields,
      default: sortFields[0],
    })
    declare sortBy: F;
  }
  return ResourcePaginationQueryDto;
}
