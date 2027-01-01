import {
  HttpException,
  HttpStatus,
  NotFoundException,
  ServiceUnavailableException,
  type ArgumentsHost,
} from '@nestjs/common';
import { type Request, type Response } from 'express';
import { Prisma } from '@prisma/client';
import {
  context,
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  trace,
} from '@opentelemetry/api';
import { RPCType, setRPCMetadata } from '@opentelemetry/core';
import {
  TracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace';
import { type PinoLogger } from 'nestjs-pino';
import { GlobalExceptionFilter } from './global-exception.filter';
import {
  NotFoundError,
  BusinessRuleError,
  ConflictError,
  UnauthorizedError,
  ForbiddenError,
  ServiceUnavailableError,
  DomainError,
} from '@/core/errors/domain.error';
import { ErrorCode } from '@/core/errors/error-codes';

interface RequestWithMeta extends Request {
  customMeta?: Record<string, unknown>;
}

const logError = vi.fn();
const mockLogger = {
  setContext: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: logError,
} as unknown as PinoLogger;

describe('GlobalExceptionFilter', () => {
  let filter: GlobalExceptionFilter;
  let mockResponse: Partial<Response>;
  let mockRequest: Partial<RequestWithMeta>;
  let mockArgumentsHost: ArgumentsHost;

  beforeEach(() => {
    filter = new GlobalExceptionFilter(mockLogger);
    mockResponse = {
      header: vi.fn().mockReturnThis(),
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    };
    mockRequest = {
      method: 'GET',
      url: '/test',
      originalUrl: '/test',
    };
    mockArgumentsHost = {
      switchToHttp: () => ({
        getResponse: () => mockResponse,
        getRequest: () => mockRequest,
      }),
    } as unknown as ArgumentsHost;
  });

  it('should handle HttpException correctly', () => {
    const exception = new HttpException('Forbidden', HttpStatus.FORBIDDEN);
    filter.catch(exception, mockArgumentsHost);

    expect(mockResponse.status).toHaveBeenCalledWith(HttpStatus.FORBIDDEN);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: 'HTTP', // HttpException -> HTTP
          message: 'Forbidden',
        }) as unknown,
      }) as unknown,
    );
  });

  it('should handle generic DomainError and return 400', () => {
    class SomeDomainError extends DomainError {
      constructor() {
        super('Generic error', 'GENERIC_CODE');
      }
    }
    const error = new SomeDomainError();
    filter.catch(error, mockArgumentsHost);

    expect(mockResponse.status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: 'GENERIC_CODE',
        }) as unknown,
      }) as unknown,
    );
  });

  it('should handle complex HttpException correctly', () => {
    const resBody = {
      message: 'Custom error',
      error: 'CUSTOM_CODE',
      details: { foo: 'bar' },
    };
    const exception = new HttpException(resBody, HttpStatus.BAD_REQUEST);
    filter.catch(exception, mockArgumentsHost);

    expect(mockResponse.status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: {
          statusCode: 400,
          code: 'CUSTOM_CODE',
          message: 'Custom error',
          details: { foo: 'bar' },
        },
      }) as unknown,
    );
  });

  it('should handle HttpException with empty object response', () => {
    const exception = new HttpException({}, HttpStatus.BAD_REQUEST);
    filter.catch(exception, mockArgumentsHost);

    expect(mockResponse.status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: 'HTTP_EXCEPTION',
          message: 'Http Exception',
        }) as unknown,
      }) as unknown,
    );
  });

  it('should map NotFoundError to 404', () => {
    const error = new NotFoundError('User not found');
    filter.catch(error, mockArgumentsHost);

    expect(mockResponse.status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: ErrorCode.NOT_FOUND,
          message: 'User not found',
        }) as unknown,
      }) as unknown,
    );
  });

  it('should map BusinessRuleError to 400', () => {
    const error = new BusinessRuleError('Invalid state');
    filter.catch(error, mockArgumentsHost);

    expect(mockResponse.status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: ErrorCode.BUSINESS_RULE_VIOLATION,
        }) as unknown,
      }) as unknown,
    );
  });

  it('should map ConflictError to 409', () => {
    const error = new ConflictError('Already exists');
    filter.catch(error, mockArgumentsHost);

    expect(mockResponse.status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: ErrorCode.CONFLICT,
        }) as unknown,
      }) as unknown,
    );
  });

  const uniqueViolation = (meta?: Record<string, unknown>) =>
    new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: 'test',
      meta,
    });

  const expectConflict = (message: string) => {
    expect(mockResponse.status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: ErrorCode.CONFLICT,
          message,
        }) as unknown,
      }) as unknown,
    );
  };

  it('should map P2002 to 409 naming the field from the driver adapter', () => {
    filter.catch(
      uniqueViolation({
        modelName: 'User',
        driverAdapterError: {
          cause: {
            originalMessage:
              'duplicate key value violates unique constraint "User_email_key"',
            constraint: { fields: ['email'] },
          },
        },
      }),
      mockArgumentsHost,
    );

    expectConflict('Email is already in use');
  });

  it('should map P2002 to 409 naming the field from the driver adapter index name', () => {
    filter.catch(
      uniqueViolation({
        modelName: 'User',
        driverAdapterError: {
          cause: {
            kind: 'UniqueConstraintViolation',
            constraint: { index: 'users_email_key' },
            table: 'users',
          },
        },
      }),
      mockArgumentsHost,
    );

    expectConflict('Email is already in use');
  });

  it.each([
    ['a composite index', 'users_tenantId_email_key', 'users'],
    ['a custom index name', 'uniq_email', 'users'],
    ['an index of another table', 'roles_name_key', 'users'],
    ['a missing table', 'users_email_key', undefined],
  ])(
    'should use the generic 409 message for %s from the driver adapter',
    (_case, index, table) => {
      filter.catch(
        uniqueViolation({
          driverAdapterError: { cause: { constraint: { index }, table } },
        }),
        mockArgumentsHost,
      );

      expectConflict('Resource already exists');
    },
  );

  it('should map P2002 to 409 naming the field from meta.target', () => {
    filter.catch(uniqueViolation({ target: ['email'] }), mockArgumentsHost);

    expectConflict('Email is already in use');
  });

  it('should use the generic 409 message for a composite unique key', () => {
    filter.catch(
      uniqueViolation({ target: ['tenantId', 'email'] }),
      mockArgumentsHost,
    );

    expectConflict('Resource already exists');
  });

  it('should fall back to a generic 409 message without leaking a constraint name', () => {
    filter.catch(
      uniqueViolation({ target: 'User_email_key' }),
      mockArgumentsHost,
    );

    expectConflict('Resource already exists');
  });

  it('should fall back to a generic 409 message when meta is missing', () => {
    filter.catch(uniqueViolation(), mockArgumentsHost);

    expectConflict('Resource already exists');
  });

  it('should keep other Prisma known errors as 500', () => {
    const error = new Prisma.PrismaClientKnownRequestError('Record not found', {
      code: 'P2025',
      clientVersion: 'test',
    });
    filter.catch(error, mockArgumentsHost);

    expect(mockResponse.status).toHaveBeenCalledWith(
      HttpStatus.INTERNAL_SERVER_ERROR,
    );
  });

  it('should map an unavailable database to 503 without leaking the cause', () => {
    filter.catch(
      new Error('timeout exceeded when trying to connect'),
      mockArgumentsHost,
    );

    expect(mockResponse.status).toHaveBeenCalledWith(
      HttpStatus.SERVICE_UNAVAILABLE,
    );
    expect(mockResponse.header).toHaveBeenCalledWith('Retry-After', '5');
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: ErrorCode.SERVICE_UNAVAILABLE,
          message: 'Service temporarily unavailable, please retry',
        }) as unknown,
      }) as unknown,
    );
    // ERR-01: the code goes to the log too, so an alert can match APP-004
    expect(logError).toHaveBeenCalledWith(
      {
        err: expect.any(Error) as unknown,
        errorCode: ErrorCode.SERVICE_UNAVAILABLE,
      },
      'GET /test 503 - timeout exceeded when trying to connect',
    );
  });

  it('should map ServiceUnavailableError to 503 with its Retry-After', () => {
    filter.catch(
      new ServiceUnavailableError('Service temporarily unavailable', 1),
      mockArgumentsHost,
    );

    expect(mockResponse.status).toHaveBeenCalledWith(
      HttpStatus.SERVICE_UNAVAILABLE,
    );
    expect(mockResponse.header).toHaveBeenCalledWith('Retry-After', '1');
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: ErrorCode.SERVICE_UNAVAILABLE,
        }) as unknown,
      }) as unknown,
    );
  });

  // Review of #244: a health report object as errorCode made the field
  // flattened in Elasticsearch and dropped the later APP-004 logs
  it('should leave errorCode out of the log when the code is not a string', () => {
    const report = { prisma_default: { status: 'down' } };
    filter.catch(
      new ServiceUnavailableException({ status: 'error', error: report }),
      mockArgumentsHost,
    );

    expect(mockResponse.status).toHaveBeenCalledWith(
      HttpStatus.SERVICE_UNAVAILABLE,
    );
    expect(logError).toHaveBeenLastCalledWith(
      { err: expect.any(ServiceUnavailableException) as unknown },
      expect.stringMatching(/^GET \/test 503 - /),
    );
  });

  it('should map UnauthorizedError to 401', () => {
    const error = new UnauthorizedError();
    filter.catch(error, mockArgumentsHost);

    expect(mockResponse.status).toHaveBeenCalledWith(HttpStatus.UNAUTHORIZED);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: ErrorCode.UNAUTHORIZED,
        }) as unknown,
      }) as unknown,
    );
  });

  it('should map ServiceUnavailableError to 503 with its code', () => {
    filter.catch(new ServiceUnavailableError('down'), mockArgumentsHost);

    expect(mockResponse.status).toHaveBeenCalledWith(
      HttpStatus.SERVICE_UNAVAILABLE,
    );
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: ErrorCode.SERVICE_UNAVAILABLE,
          message: 'down',
        }) as unknown,
      }) as unknown,
    );
  });

  it('should map ForbiddenError to 403', () => {
    const error = new ForbiddenError();
    filter.catch(error, mockArgumentsHost);

    expect(mockResponse.status).toHaveBeenCalledWith(HttpStatus.FORBIDDEN);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: ErrorCode.FORBIDDEN,
        }) as unknown,
      }) as unknown,
    );
  });

  it('should handle generic Error and return generic 500 without leaking message', () => {
    const error = new Error('Unexpected problem');
    filter.catch(error, mockArgumentsHost);

    expect(mockResponse.status).toHaveBeenCalledWith(
      HttpStatus.INTERNAL_SERVER_ERROR,
    );
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: ErrorCode.INTERNAL_ERROR,
          message: 'An unexpected error occurred',
        }) as unknown,
      }) as unknown,
    );
  });

  it('should handle non-Error objects and return 500', () => {
    filter.catch('some weird error', mockArgumentsHost);

    expect(mockResponse.status).toHaveBeenCalledWith(
      HttpStatus.INTERNAL_SERVER_ERROR,
    );
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: ErrorCode.INTERNAL_ERROR,
          message: 'An unexpected error occurred',
        }) as unknown,
      }) as unknown,
    );
  });

  it('should include customMeta and filters in response meta', () => {
    const customMeta = { module: 'health', severity: 'high' };
    const query = { foo: 'bar' };
    mockRequest.customMeta = customMeta;
    mockRequest.query = query;

    const exception = new Error('Test error');
    filter.catch(exception, mockArgumentsHost);

    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        meta: expect.objectContaining({
          module: 'health',
          severity: 'high',
          filters: { foo: 'bar' },
        }) as unknown,
      }) as unknown,
    );
  });

  it('should report the original URL, not the one a mounted router rewrote', () => {
    const logWarn = vi.spyOn(mockLogger, 'warn');
    // A router mounted on a prefix strips it from request.url
    mockRequest = {
      method: 'GET',
      url: '/v1/nope',
      originalUrl: '/api/v1/nope',
    };

    filter.catch(
      new NotFoundException('Cannot GET /api/v1/nope'),
      mockArgumentsHost,
    );

    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        meta: expect.objectContaining({ path: '/api/v1/nope' }) as unknown,
      }) as unknown,
    );
    // ERR-01: the warn carries the same code as the response
    expect(logWarn).toHaveBeenCalledWith(
      { errorCode: 'Not Found' },
      'GET /api/v1/nope 404 - Cannot GET /api/v1/nope',
    );
  });

  // Debt 141: a search by e-mail went to the warn and error messages
  it.each([
    ['warn', new NotFoundException('Not found'), 404],
    ['error', new Error('boom'), 500],
  ] as const)(
    'should hide the query values in the %s message',
    (level, exception, status) => {
      const log = vi.spyOn(mockLogger, level);
      mockRequest = {
        method: 'GET',
        url: '/api/v1/users?search=admin%40admin.com',
        originalUrl: '/api/v1/users?search=admin%40admin.com',
        query: { search: 'admin@admin.com' },
      };

      filter.catch(exception, mockArgumentsHost);

      const message = log.mock.lastCall?.at(-1) as string;
      expect(message).toMatch(
        new RegExp(`^GET /api/v1/users\\?search=REDACTED ${status} - `),
      );
      expect(JSON.stringify(log.mock.lastCall)).not.toContain('admin');
    },
  );

  // Review of debt 141: the router 404 message repeats the raw URL
  it('should hide the query values in the router 404 message', () => {
    const logWarn = vi.spyOn(mockLogger, 'warn');
    const url = '/api/v1/nope/123?email=nfcanary%40example.com';
    mockRequest = { method: 'GET', url, originalUrl: url };

    filter.catch(new NotFoundException(`Cannot GET ${url}`), mockArgumentsHost);

    expect(logWarn).toHaveBeenLastCalledWith(
      { errorCode: 'Not Found' },
      'GET /api/v1/nope/123?email=REDACTED 404 - Cannot GET /api/v1/nope/123?email=REDACTED',
    );
    expect(JSON.stringify(logWarn.mock.lastCall)).not.toContain('nfcanary');
  });

  describe('on the SERVER span', () => {
    const exporter = new InMemorySpanExporter();
    const tracer = new TracerProvider({
      spanProcessors: [new SimpleSpanProcessor({ exporter })],
    }).getTracer('test');

    // Runs the filter as the HTTP instrumentation leaves the request context:
    // the SERVER span in the RPC metadata, then ends it with the status code
    const catchInServerSpan = (exception: unknown) => {
      const span = tracer.startSpan('GET /test', { kind: SpanKind.SERVER });
      const ctx = setRPCMetadata(trace.setSpan(ROOT_CONTEXT, span), {
        type: RPCType.HTTP,
        span,
      });
      vi.spyOn(context, 'active').mockReturnValue(ctx);
      filter.catch(exception, mockArgumentsHost);
      span.end();
      return exporter.getFinishedSpans()[0];
    };

    afterEach(() => {
      vi.restoreAllMocks();
      exporter.reset();
    });

    it('records the exception and the error code of a 500', () => {
      const error = new Prisma.PrismaClientKnownRequestError('column missing', {
        code: 'P2022',
        clientVersion: 'test',
      });

      const span = catchInServerSpan(error);

      expect(span.attributes['app.error.code']).toBe(ErrorCode.INTERNAL_ERROR);
      expect(span.events).toHaveLength(1);
      expect(span.events[0].name).toBe('exception');
      expect(span.events[0].attributes).toMatchObject({
        'exception.type': 'P2022',
        'exception.message': 'column missing',
      });
      expect(span.status.code).toBe(SpanStatusCode.UNSET);
    });

    it('records the 503 of an unavailable database as APP-004', () => {
      const span = catchInServerSpan(
        new Error('Connection terminated unexpectedly'),
      );

      expect(span.attributes['app.error.code']).toBe(
        ErrorCode.SERVICE_UNAVAILABLE,
      );
      expect(span.events[0].attributes).toMatchObject({
        'exception.message': 'Connection terminated unexpectedly',
      });
    });

    it('leaves the span of a 4xx untouched', () => {
      const span = catchInServerSpan(new NotFoundError('User not found'));

      expect(span.attributes['app.error.code']).toBeUndefined();
      expect(span.events).toHaveLength(0);
    });
  });
});
