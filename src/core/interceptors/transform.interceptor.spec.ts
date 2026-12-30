import type { Mock } from 'vitest';
import { type ExecutionContext, type CallHandler } from '@nestjs/common';
import { type Reflector } from '@nestjs/core';
import { lastValueFrom, of } from 'rxjs';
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
      getAllAndOverride: vi.fn(),
    } as unknown as Reflector;
    interceptor = new TransformInterceptor(reflector);
    executionContext = {
      getType: vi.fn().mockReturnValue('http'),
      switchToHttp: vi.fn().mockReturnThis(),
      getHandler: vi.fn(),
      getClass: vi.fn(),
      getRequest: vi.fn().mockReturnValue({
        url: '/test-path',
        query: { search: 'term' },
      }),
      getResponse: vi.fn().mockReturnValue({
        statusCode: 201,
      }),
    } as unknown as ExecutionContext;
    callHandler = {
      handle: vi.fn().mockReturnValue(of('test-data')),
    };
  });

  it('should return original data if context type is not http', async () => {
    (executionContext.getType as Mock).mockReturnValue('rpc');
    const result = await lastValueFrom(
      interceptor.intercept(executionContext, callHandler),
    );
    expect(result).toBe('test-data');
  });

  it('should unwrap { data, meta } returned by the handler (pagination)', async () => {
    const pagination = { page: 1, limit: 10, total: 2, totalPages: 1 };
    (callHandler.handle as Mock).mockReturnValue(
      of({ data: ['a', 'b'], meta: { pagination } }),
    );
    const result = await lastValueFrom(
      interceptor.intercept(executionContext, callHandler),
    );
    expect(result).toMatchObject({
      data: ['a', 'b'],
      meta: { pagination, count: 2, path: '/test-path' },
    });
  });

  it('should transform response to { data, meta }', async () => {
    const result = await lastValueFrom(
      interceptor.intercept(executionContext, callHandler),
    );
    expect(result).toMatchObject({
      data: 'test-data',
      meta: {
        path: '/test-path',
        filters: { search: 'term' },
      },
    });
  });

  it('should read the status code after the handler runs', async () => {
    const response = { statusCode: 200 };
    (executionContext.switchToHttp().getResponse as Mock).mockReturnValue(
      response,
    );
    callHandler.handle = vi.fn().mockImplementation(() => {
      response.statusCode = 201;
      return of('created');
    });
    const result = await lastValueFrom(
      interceptor.intercept(executionContext, callHandler),
    );
    expect(result?.meta.statusCode).toBe(201);
  });

  it('should not wrap a 204 response', async () => {
    (executionContext.switchToHttp().getResponse as Mock).mockReturnValue({
      statusCode: 204,
    });
    callHandler.handle = vi.fn().mockReturnValue(of(undefined));
    const result = await lastValueFrom(
      interceptor.intercept(executionContext, callHandler),
    );
    expect(result).toBeUndefined();
  });
});
