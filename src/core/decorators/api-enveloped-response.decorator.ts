import { applyDecorators, HttpStatus, type Type } from '@nestjs/common';
import { ApiExtraModels, ApiResponse, getSchemaPath } from '@nestjs/swagger';
import { MetaDto } from '../dto/api-response.dto';

/**
 * Documents a success response the way TransformInterceptor sends it:
 * `{ meta: MetaDto, data: model }`.
 */
export const ApiEnvelopedResponse = (
  model: Type,
  status: HttpStatus = HttpStatus.OK,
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
          data: { $ref: getSchemaPath(model) },
        },
      },
    }),
  );
