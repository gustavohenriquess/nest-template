import { Test, TestingModule } from '@nestjs/testing';
import { CacheInterceptor } from './cache.interceptor';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { CacheService } from '../cache.service';
import { ExecutionContext, CallHandler, Logger } from '@nestjs/common';
import { of, firstValueFrom } from 'rxjs';
import { CACHE_METADATA_KEY } from '../decorators/cache.decorator';
import { INVALIDATE_CACHE_METADATA_KEY } from '../decorators/invalidate-cache.decorator';

describe('CacheInterceptor', () => {
  let interceptor: CacheInterceptor;
  let mockReflector: Partial<Reflector>;
  let mockCacheService: Partial<CacheService>;
  let mockConfigService: Partial<ConfigService>;

  let mockExecutionContext: Partial<ExecutionContext>;
  let mockCallHandler: Partial<CallHandler>;

  beforeEach(async () => {
    mockReflector = {
      get: jest.fn(),
    };

    mockCacheService = {
      get: jest.fn(),
      set: jest.fn().mockResolvedValue(undefined),
      del: jest.fn(),
      getNamespaceVersion: jest.fn().mockResolvedValue(1),
      incrementNamespaceVersion: jest.fn().mockResolvedValue(undefined),
    };

    mockConfigService = {
      get: jest.fn().mockImplementation((key: string) => {
        if (key === 'CACHE_ENABLED') return true;
        if (key === 'CACHE_DEFAULT_TTL') return 60;
        return null;
      }),
    };

    mockExecutionContext = {
      getHandler: jest.fn().mockReturnValue(function testHandler() {}),
      getClass: jest.fn().mockReturnValue(class TestController {}),
      getType: jest.fn().mockReturnValue('http'),
      switchToHttp: jest.fn().mockReturnValue({
        getRequest: jest.fn().mockReturnValue({
          method: 'GET',
          path: '/api/v1/users/123',
          query: { q: 'search' },
        }),
      }),
    };

    mockCallHandler = {
      handle: jest.fn().mockReturnValue(of('new_response')),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CacheInterceptor,
        { provide: Reflector, useValue: mockReflector },
        { provide: CacheService, useValue: mockCacheService },
        { provide: ConfigService, useValue: mockConfigService },
      ],
    }).compile();

    interceptor = module.get<CacheInterceptor>(CacheInterceptor);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined and constructable', () => {
    expect(interceptor).toBeDefined();
    expect(
      new CacheInterceptor(
        mockReflector as Reflector,
        mockCacheService as CacheService,
        mockConfigService as ConfigService,
      ),
    ).toBeDefined();
  });

  it('should bypass cache if CACHE_ENABLED is false', async () => {
    (mockConfigService.get as jest.Mock).mockReturnValue(false);

    const result = await interceptor.intercept(
      mockExecutionContext as ExecutionContext,
      mockCallHandler as CallHandler,
    );

    await firstValueFrom(result);
    expect(mockCallHandler.handle).toHaveBeenCalled();
    expect(mockReflector.get).not.toHaveBeenCalled();
  });

  it('should bypass cache if CACHE_ENABLED is undefined', async () => {
    (mockConfigService.get as jest.Mock).mockImplementation((key: string) => {
      if (key === 'CACHE_ENABLED') return undefined;
      return null;
    });

    const result = await interceptor.intercept(
      mockExecutionContext as ExecutionContext,
      mockCallHandler as CallHandler,
    );

    await firstValueFrom(result);
    expect(mockCallHandler.handle).toHaveBeenCalled();
    expect(mockReflector.get).not.toHaveBeenCalled();
  });

  it('should bypass cache if no metadata is present', async () => {
    (mockReflector.get as jest.Mock).mockReturnValue(undefined);

    const result = await interceptor.intercept(
      mockExecutionContext as ExecutionContext,
      mockCallHandler as CallHandler,
    );

    await firstValueFrom(result);
    expect(mockCallHandler.handle).toHaveBeenCalled();
    expect(mockCacheService.get).not.toHaveBeenCalled();
  });

  describe('InvalidateCache', () => {
    it('should invalidate specific key', async () => {
      (mockReflector.get as jest.Mock).mockImplementation(
        (metadataKey: string) => {
          if (metadataKey === INVALIDATE_CACHE_METADATA_KEY) {
            return { key: 'custom_key' };
          }
          return undefined;
        },
      );

      const result = await interceptor.intercept(
        mockExecutionContext as ExecutionContext,
        mockCallHandler as CallHandler,
      );

      await firstValueFrom(result);
      expect(mockCallHandler.handle).toHaveBeenCalled();
      expect(mockCacheService.incrementNamespaceVersion).toHaveBeenCalledWith(
        'custom_key',
      );
    });

    it('should invalidate auto key', async () => {
      (mockReflector.get as jest.Mock).mockImplementation(
        (metadataKey: string) => {
          if (metadataKey === INVALIDATE_CACHE_METADATA_KEY) {
            return {}; // no explicit key
          }
          return undefined;
        },
      );

      const result = await interceptor.intercept(
        mockExecutionContext as ExecutionContext,
        mockCallHandler as CallHandler,
      );

      await firstValueFrom(result);
      expect(mockCallHandler.handle).toHaveBeenCalled();
      expect(mockCacheService.incrementNamespaceVersion).toHaveBeenCalledWith(
        'TestController',
      );
    });

    it('should only respond after the invalidation finishes', async () => {
      (mockReflector.get as jest.Mock).mockImplementation(
        (metadataKey: string) =>
          metadataKey === INVALIDATE_CACHE_METADATA_KEY ? {} : undefined,
      );
      let finishInvalidation!: () => void;
      (mockCacheService.incrementNamespaceVersion as jest.Mock).mockReturnValue(
        new Promise<void>((resolve) => (finishInvalidation = resolve)),
      );

      const result = await interceptor.intercept(
        mockExecutionContext as ExecutionContext,
        mockCallHandler as CallHandler,
      );
      let responded = false;
      const response = firstValueFrom(result).then((value: unknown) => {
        responded = true;
        return value;
      });

      await new Promise((resolve) => setImmediate(resolve));
      expect(responded).toBe(false);

      finishInvalidation();
      await expect(response).resolves.toBe('new_response');
    });
  });

  describe('Cache', () => {
    it('should return cached response if hit', async () => {
      (mockReflector.get as jest.Mock).mockImplementation(
        (metadataKey: string) => {
          if (metadataKey === CACHE_METADATA_KEY) {
            return { key: 'my_cache_key', ttl: 120 };
          }
          return undefined;
        },
      );

      (mockCacheService.get as jest.Mock).mockResolvedValue('cached_response');

      const result = await interceptor.intercept(
        mockExecutionContext as ExecutionContext,
        mockCallHandler as CallHandler,
      );

      const value: unknown = await firstValueFrom(result);
      expect(value).toEqual('cached_response');
      expect(mockCallHandler.handle).not.toHaveBeenCalled();
      expect(mockCacheService.get).toHaveBeenCalledWith(
        'my_cache_key:v1:GET /api/v1/users/123:[["q","search"]]',
      );
    });

    it('should set cache if miss using auto key and default TTL', async () => {
      (mockReflector.get as jest.Mock).mockImplementation(
        (metadataKey: string) => {
          if (metadataKey === CACHE_METADATA_KEY) {
            return {}; // no explicit key or ttl
          }
          return undefined;
        },
      );

      (mockCacheService.get as jest.Mock).mockResolvedValue(null);

      const result = await interceptor.intercept(
        mockExecutionContext as ExecutionContext,
        mockCallHandler as CallHandler,
      );

      const value: unknown = await firstValueFrom(result);
      expect(value).toEqual('new_response');
      expect(mockCallHandler.handle).toHaveBeenCalled();
      expect(mockCacheService.set).toHaveBeenCalledWith(
        'TestController:v1:GET /api/v1/users/123:[["q","search"]]',
        'new_response',
        60, // default from config
      );
    });

    it('should set cache with 60 fallback TTL when CACHE_DEFAULT_TTL is undefined', async () => {
      (mockConfigService.get as jest.Mock).mockImplementation((key: string) => {
        if (key === 'CACHE_ENABLED') return true;
        if (key === 'CACHE_DEFAULT_TTL') return undefined; // trigger ?? 60
        return null;
      });

      (mockReflector.get as jest.Mock).mockImplementation(
        (metadataKey: string) => {
          if (metadataKey === CACHE_METADATA_KEY) return {};
          return undefined;
        },
      );

      (mockCacheService.get as jest.Mock).mockResolvedValue(null);

      const result = await interceptor.intercept(
        mockExecutionContext as ExecutionContext,
        mockCallHandler as CallHandler,
      );

      await firstValueFrom(result);
      expect(mockCacheService.set).toHaveBeenCalledWith(
        'TestController:v1:GET /api/v1/users/123:[["q","search"]]',
        'new_response',
        60, // hardcoded fallback in the code ?? 60
      );
    });

    it('should respond without waiting for the cache write and log a failed write as a warning', async () => {
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      (mockReflector.get as jest.Mock).mockImplementation(
        (metadataKey: string) =>
          metadataKey === CACHE_METADATA_KEY ? {} : undefined,
      );
      (mockCacheService.get as jest.Mock).mockResolvedValue(null);
      let failWrite!: (err: Error) => void;
      (mockCacheService.set as jest.Mock).mockReturnValue(
        new Promise<void>((_resolve, reject) => (failWrite = reject)),
      );

      const result = await interceptor.intercept(
        mockExecutionContext as ExecutionContext,
        mockCallHandler as CallHandler,
      );

      // The write is still pending, yet the response is already out
      await expect(firstValueFrom(result)).resolves.toBe('new_response');

      failWrite(new Error('redis down'));
      await new Promise((resolve) => setImmediate(resolve));
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('redis down'));
      warn.mockRestore();
    });

    describe('key and scope', () => {
      const request = (parts: Record<string, unknown>) =>
        (mockExecutionContext.switchToHttp as jest.Mock).mockReturnValue({
          getRequest: () => ({
            method: 'GET',
            path: '/api/v1/users',
            query: {},
            ...parts,
          }),
        });

      beforeEach(() => {
        (mockReflector.get as jest.Mock).mockImplementation(
          (metadataKey: string) =>
            metadataKey === CACHE_METADATA_KEY ? {} : undefined,
        );
        (mockCacheService.get as jest.Mock).mockResolvedValue(null);
      });

      const run = async (): Promise<unknown> =>
        firstValueFrom(
          await interceptor.intercept(
            mockExecutionContext as ExecutionContext,
            mockCallHandler as CallHandler,
          ),
        );

      it('should use the same key whatever the query parameter order', async () => {
        request({ query: { page: '1', limit: '10' } });
        await run();
        request({ query: { limit: '10', page: '1' } });
        await run();

        const [first, second] = (
          mockCacheService.get as jest.Mock
        ).mock.calls.map(([key]: [string]) => key);
        expect(first).toBe(second);
        expect(first).toBe(
          'TestController:v1:GET /api/v1/users:[["limit","10"],["page","1"]]',
        );
      });

      it('should not put the user in the key', async () => {
        request({ user: { sub: 'user-1' } });
        await run();
        request({ user: { sub: 'user-2' } });
        await run();

        const keys = (mockCacheService.get as jest.Mock).mock.calls.map(
          ([key]: [string]) => key,
        );
        expect(keys[0]).toBe(keys[1]);
        expect(keys[0]).not.toContain('user-');
      });

      it('should not cache a non-GET route marked with @Cache()', async () => {
        request({ method: 'POST' });

        await expect(run()).resolves.toBe('new_response');
        expect(mockCacheService.get).not.toHaveBeenCalled();
        expect(mockCacheService.set).not.toHaveBeenCalled();
      });

      it('should not cache outside HTTP', async () => {
        (mockExecutionContext.getType as jest.Mock).mockReturnValue('rpc');

        await expect(run()).resolves.toBe('new_response');
        expect(mockExecutionContext.switchToHttp).not.toHaveBeenCalled();
        expect(mockCacheService.get).not.toHaveBeenCalled();
      });
    });
  });
});
