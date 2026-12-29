import { applyDecorators, HttpStatus, type Type } from '@nestjs/common';
import { ApiExtraModels, ApiResponse, getSchemaPath } from '@nestjs/swagger';
import { MetaDto } from '@/core/dto/api-response.dto';

/**
 * Documents a success response the way TransformInterceptor sends it:
 * `{ meta: MetaDto, data: model }` (or `data: model[]` with `isArray`).
 */
export const ApiEnvelopedResponse = (
  model: Type,
  status: HttpStatus = HttpStatus.OK,
  { isArray = false }: { isArray?: boolean } = {},
) =>
  applyDecorators(
    ApiExtraModels(MetaDto, model),
    ApiResponse({
      status,
      schema: {
        type: 'object',
        required: ['meta', 'data'],
        properties: {
          meta: { $ref: getSchemaPath(MetaDto) },
          data: isArray
            ? { type: 'array', items: { $ref: getSchemaPath(model) } }
            : { $ref: getSchemaPath(model) },
        },
      },
    }),
  );
