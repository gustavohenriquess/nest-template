import { Body, Controller, Get, INestApplication, Post } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { z } from 'zod';
import { getLoggerToken } from 'nestjs-pino';
import { UseZodSchema } from '@/core/decorators/zod.decorator';
import { ErrorCode } from '@/core/errors/error-codes';
import { GlobalExceptionFilter } from '@/core/filters/global-exception.filter';
import { ZodValidationPipe } from '@/core/pipes/zod-validation.pipe';

const SampleSchema = z.object({
  email: z.email(),
});

@UseZodSchema(SampleSchema)
class SampleDto {
  email!: string;
}

@Controller('contract-test')
class ContractTestController {
  @Post('validate')
  validate(@Body() body: SampleDto) {
    return body;
  }

  @Get('boom')
  boom() {
    throw new Error('sensitive internal database error');
  }
}

describe('HTTP Error Contract (E2E)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ContractTestController],
      providers: [
        { provide: APP_PIPE, useClass: ZodValidationPipe },
        { provide: APP_FILTER, useClass: GlobalExceptionFilter },
        {
          provide: getLoggerToken(GlobalExceptionFilter.name),
          useValue: { warn: jest.fn(), error: jest.fn() },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    await app.close();
  });

  it('should return 400 with APP-002 and field details on Zod validation failure', async () => {
    const response = await request(
      app.getHttpServer() as Parameters<typeof request>[0],
    )
      .post('/contract-test/validate')
      .send({ email: 'not-an-email' })
      .expect(400);

    expect(response.body).toEqual(
      expect.objectContaining({
        error: expect.objectContaining({
          statusCode: 400,
          code: ErrorCode.VALIDATION_ERROR,
          message: 'Validation failed',
          details: expect.objectContaining({
            email: expect.any(Array) as unknown,
          }) as unknown,
        }) as unknown,
      }),
    );
  });

  it('should return generic 500 without leaking internal error messages', async () => {
    const response = await request(
      app.getHttpServer() as Parameters<typeof request>[0],
    )
      .get('/contract-test/boom')
      .expect(500);

    expect(response.body).toEqual(
      expect.objectContaining({
        error: {
          statusCode: 500,
          code: ErrorCode.INTERNAL_ERROR,
          message: 'An unexpected error occurred',
          details: null,
        },
      }),
    );
    expect(JSON.stringify(response.body)).not.toContain(
      'sensitive internal database error',
    );
  });
});
