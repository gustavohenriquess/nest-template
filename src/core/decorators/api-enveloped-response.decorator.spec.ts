import { HttpStatus } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
// Metadata key @nestjs/swagger uses for @ApiResponse (not exported by the package)
const API_RESPONSE_METADATA = 'swagger/apiResponse';
import { ApiEnvelopedResponse } from './api-enveloped-response.decorator';

class SampleDto {
  @ApiProperty()
  name!: string;
}

class SampleController {
  @ApiEnvelopedResponse(SampleDto)
  one(this: void): void {}

  @ApiEnvelopedResponse(SampleDto, HttpStatus.OK, { isArray: true })
  many(this: void): void {}
}

const dataSchema = (method: keyof SampleController): unknown => {
  const responses = Reflect.getMetadata(
    API_RESPONSE_METADATA,
    SampleController.prototype[method],
  ) as Record<string, { schema: { properties: { data: unknown } } }>;
  return responses['200'].schema.properties.data;
};

describe('ApiEnvelopedResponse', () => {
  it('documents data as the model by default', () => {
    expect(dataSchema('one')).toEqual({
      $ref: '#/components/schemas/SampleDto',
    });
  });

  it('documents data as an array of the model with isArray', () => {
    expect(dataSchema('many')).toEqual({
      type: 'array',
      items: { $ref: '#/components/schemas/SampleDto' },
    });
  });
});
