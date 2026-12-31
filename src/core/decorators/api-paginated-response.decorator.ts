import { applyDecorators, type Type } from '@nestjs/common';
import { ApiExtraModels, ApiOkResponse, getSchemaPath } from '@nestjs/swagger';
import { MetaDto } from '@/core/dto/api-response.dto';
import { PaginationMeta } from '@/core/dto/paginated-response.dto';

/**
 * Documents a 200 paginated list the way TransformInterceptor sends it:
 * `{ meta: MetaDto + pagination, data: model[] }`.
 */
export const ApiPaginatedResponse = (model: Type) =>
  applyDecorators(
    ApiExtraModels(MetaDto, PaginationMeta, model),
    ApiOkResponse({
      schema: {
        type: 'object',
        required: ['meta', 'data'],
        properties: {
          meta: {
            allOf: [
              { $ref: getSchemaPath(MetaDto) },
              {
                type: 'object',
                required: ['pagination'],
                properties: {
                  pagination: { $ref: getSchemaPath(PaginationMeta) },
                },
              },
            ],
          },
          data: { type: 'array', items: { $ref: getSchemaPath(model) } },
        },
      },
    }),
  );
