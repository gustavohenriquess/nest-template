import { type ExecutionContext, type CallHandler } from '@nestjs/common';
import { type Reflector } from '@nestjs/core';
import { of } from 'rxjs';
import { TransformInterceptor } from './transform.interceptor';
import { formatSuccessResponse } from './transform-response.helper';

describe('TransformResponseHelper', () => {
  it('should format simple object correctly', () => {
    const result = formatSuccessResponse('data', '/path', {}, undefined);
    expect(result.data).toBe('data');
    expect(result.meta.path).toBe('/path');
    expect(result.meta.count).toBeUndefined();
  });

  it('should format array and include count', () => {
    const result = formatSuccessResponse(['a', 'b'], '/path', {}, undefined);
    expect(result.data).toHaveLength(2);
    expect(result.meta.count).toBe(2);
  });

  it('should merge custom metadata', () => {
    const result = formatSuccessResponse('data', '/path', {}, { foo: 'bar' });
    expect(result.meta.foo).toBe('bar');
  });

  it('should work with undefined customMeta', () => {
    const result = formatSuccessResponse('data', '/path', {}, undefined);
    expect(result.meta.timestamp).toBeDefined();
  });
});

describe('TransformInterceptor', () => {
  let interceptor: TransformInterceptor<unknown>;
  let executionContext: ExecutionContext;
  let callHandler: CallHandler;
  let reflector: Reflector;

  beforeEach(() => {
    reflector = {
      getAllAndOverride: jest.fn(),
    } as unknown as Reflector;
    interceptor = new TransformInterceptor(reflector);
    executionContext = {
      getType: jest.fn().mockReturnValue('http'),
      switchToHttp: jest.fn().mockReturnThis(),
      getHandler: jest.fn(),
      getClass: jest.fn(),
      getRequest: jest.fn().mockReturnValue({
        url: '/test-path',
        query: { search: 'term' },
      }),
      getResponse: jest.fn().mockReturnValue({
        statusCode: 201,
      }),
    } as unknown as ExecutionContext;
    callHandler = {
      handle: jest.fn().mockReturnValue(of('test-data')),
    };
  });

  it('should return original data if context type is not http', (done) => {
    (executionContext.getType as jest.Mock).mockReturnValue('rpc');
    interceptor.intercept(executionContext, callHandler).subscribe((result) => {
      expect(result).toBe('test-data');
      done();
    });
  });

  it('should unwrap { data, meta } returned by the handler (pagination)', (done) => {
    const pagination = { page: 1, limit: 10, total: 2, totalPages: 1 };
    (callHandler.handle as jest.Mock).mockReturnValue(
      of({ data: ['a', 'b'], meta: { pagination } }),
    );
    interceptor.intercept(executionContext, callHandler).subscribe((result) => {
      expect(result).toMatchObject({
        data: ['a', 'b'],
        meta: { pagination, count: 2, path: '/test-path' },
      });
      done();
    });
  });

  it('should transform response to { data, meta }', (done) => {
    interceptor.intercept(executionContext, callHandler).subscribe((result) => {
      expect(result).toMatchObject({
        data: 'test-data',
        meta: {
          path: '/test-path',
          filters: { search: 'term' },
        },
      });
      done();
    });
  });

  it('should read the status code after the handler runs', (done) => {
    const response = { statusCode: 200 };
    (executionContext.switchToHttp().getResponse as jest.Mock).mockReturnValue(
      response,
    );
    callHandler.handle = jest.fn().mockImplementation(() => {
      response.statusCode = 201;
      return of('created');
    });
    interceptor.intercept(executionContext, callHandler).subscribe((result) => {
      expect(result?.meta.statusCode).toBe(201);
      done();
    });
  });

  it('should not wrap a 204 response', (done) => {
    (executionContext.switchToHttp().getResponse as jest.Mock).mockReturnValue({
      statusCode: 204,
    });
    callHandler.handle = jest.fn().mockReturnValue(of(undefined));
    interceptor.intercept(executionContext, callHandler).subscribe((result) => {
      expect(result).toBeUndefined();
      done();
    });
  });
});
