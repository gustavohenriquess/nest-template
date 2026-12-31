import { createHash } from 'node:crypto';
import type { Mock } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { CacheInterceptor } from './cache.interceptor';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { CacheService } from '@/core/cache/cache.service';
import { type ExecutionContext, type CallHandler } from '@nestjs/common';
import { defer, of, firstValueFrom, throwError } from 'rxjs';
import { CACHE_METADATA_KEY } from '@/core/cache/decorators/cache.decorator';
import { INVALIDATE_CACHE_METADATA_KEY } from '@/core/cache/decorators/invalidate-cache.decorator';

// The query part of the key is its SHA-256, never the raw values (debt 157)
const cacheKey = (prefix: string, query: string) =>
  `${prefix}:${createHash('sha256').update(query).digest('hex')}`;

describe('CacheInterceptor', () => {
  let interceptor: CacheInterceptor;
  let mockReflector: Partial<Reflector>;
  let mockCacheService: Partial<CacheService>;
  let mockConfigService: Partial<ConfigService>;

  let mockExecutionContext: Partial<ExecutionContext>;
  let mockCallHandler: Partial<CallHandler>;

  beforeEach(async () => {
    mockReflector = {
      get: vi.fn(),
    };

    mockCacheService = {
      get: vi.fn(),
      set: vi.fn().mockResolvedValue(undefined),
      del: vi.fn(),
      getNamespaceVersion: vi.fn().mockResolvedValue(1),
      incrementNamespaceVersion: vi.fn().mockResolvedValue(undefined),
      acquireLock: vi.fn().mockResolvedValue(null),
      releaseLock: vi.fn().mockResolvedValue(undefined),
      waitFor: vi.fn().mockResolvedValue(null),
    };

    mockConfigService = {
      get: vi.fn().mockImplementation((key: string) => {
        if (key === 'CACHE_ENABLED') return true;
        if (key === 'CACHE_DEFAULT_TTL') return 60;
        return null;
      }),
    };

    mockExecutionContext = {
      getHandler: vi.fn().mockReturnValue(function testHandler() {}),
      getClass: vi.fn().mockReturnValue(class TestController {}),
      getType: vi.fn().mockReturnValue('http'),
      switchToHttp: vi.fn().mockReturnValue({
        getRequest: vi.fn().mockReturnValue({
          method: 'GET',
          path: '/api/v1/users/123',
          query: { q: 'search' },
        }),
      }),
    };

    mockCallHandler = {
      handle: vi.fn().mockReturnValue(of('new_response')),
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
    vi.clearAllMocks();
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
    (mockConfigService.get as Mock).mockReturnValue(false);

    const result = await interceptor.intercept(
      mockExecutionContext as ExecutionContext,
      mockCallHandler as CallHandler,
    );

    await firstValueFrom(result);
    expect(mockCallHandler.handle).toHaveBeenCalled();
    expect(mockReflector.get).not.toHaveBeenCalled();
  });

  it('should bypass cache if CACHE_ENABLED is undefined', async () => {
    (mockConfigService.get as Mock).mockImplementation((key: string) => {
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
    (mockReflector.get as Mock).mockReturnValue(undefined);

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
      (mockReflector.get as Mock).mockImplementation((metadataKey: string) => {
        if (metadataKey === INVALIDATE_CACHE_METADATA_KEY) {
          return { keys: ['custom_key', 'other_key'] };
        }
        return undefined;
      });

      const result = await interceptor.intercept(
        mockExecutionContext as ExecutionContext,
        mockCallHandler as CallHandler,
      );

      await firstValueFrom(result);
      expect(mockCallHandler.handle).toHaveBeenCalled();
      expect(mockCacheService.incrementNamespaceVersion).toHaveBeenCalledWith(
        'custom_key',
      );
      expect(mockCacheService.incrementNamespaceVersion).toHaveBeenCalledWith(
        'other_key',
      );
    });

    it('should invalidate auto key', async () => {
      (mockReflector.get as Mock).mockImplementation((metadataKey: string) => {
        if (metadataKey === INVALIDATE_CACHE_METADATA_KEY) {
          return { keys: [] }; // no explicit key
        }
        return undefined;
      });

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
      (mockReflector.get as Mock).mockImplementation((metadataKey: string) =>
        metadataKey === INVALIDATE_CACHE_METADATA_KEY ? {} : undefined,
      );
      let finishInvalidation!: () => void;
      (mockCacheService.incrementNamespaceVersion as Mock).mockReturnValue(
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
      (mockReflector.get as Mock).mockImplementation((metadataKey: string) => {
        if (metadataKey === CACHE_METADATA_KEY) {
          return { key: 'my_cache_key', ttl: 120 };
        }
        return undefined;
      });

      (mockCacheService.get as Mock).mockResolvedValue('cached_response');

      const result = await interceptor.intercept(
        mockExecutionContext as ExecutionContext,
        mockCallHandler as CallHandler,
      );

      const value: unknown = await firstValueFrom(result);
      expect(value).toEqual('cached_response');
      expect(mockCallHandler.handle).not.toHaveBeenCalled();
      expect(mockCacheService.get).toHaveBeenCalledWith(
        cacheKey('my_cache_key:v1:GET /api/v1/users/123', '[["q","search"]]'),
      );
    });

    it('should set cache if miss using auto key and default TTL', async () => {
      (mockReflector.get as Mock).mockImplementation((metadataKey: string) => {
        if (metadataKey === CACHE_METADATA_KEY) {
          return { keys: [] }; // no explicit key or ttl
        }
        return undefined;
      });

      (mockCacheService.get as Mock).mockResolvedValue(null);

      const result = await interceptor.intercept(
        mockExecutionContext as ExecutionContext,
        mockCallHandler as CallHandler,
      );

      const value: unknown = await firstValueFrom(result);
      expect(value).toEqual('new_response');
      expect(mockCallHandler.handle).toHaveBeenCalled();
      expect(mockCacheService.set).toHaveBeenCalledWith(
        cacheKey('TestController:v1:GET /api/v1/users/123', '[["q","search"]]'),
        'new_response',
        60, // default from config
      );
    });

    it('should set cache with 60 fallback TTL when CACHE_DEFAULT_TTL is undefined', async () => {
      (mockConfigService.get as Mock).mockImplementation((key: string) => {
        if (key === 'CACHE_ENABLED') return true;
        if (key === 'CACHE_DEFAULT_TTL') return undefined; // trigger ?? 60
        return null;
      });

      (mockReflector.get as Mock).mockImplementation((metadataKey: string) => {
        if (metadataKey === CACHE_METADATA_KEY) return {};
        return undefined;
      });

      (mockCacheService.get as Mock).mockResolvedValue(null);

      const result = await interceptor.intercept(
        mockExecutionContext as ExecutionContext,
        mockCallHandler as CallHandler,
      );

      await firstValueFrom(result);
      expect(mockCacheService.set).toHaveBeenCalledWith(
        cacheKey('TestController:v1:GET /api/v1/users/123', '[["q","search"]]'),
        'new_response',
        60, // hardcoded fallback in the code ?? 60
      );
    });

    it('should respond without waiting for the cache write', async () => {
      (mockReflector.get as Mock).mockImplementation((metadataKey: string) =>
        metadataKey === CACHE_METADATA_KEY ? {} : undefined,
      );
      (mockCacheService.get as Mock).mockResolvedValue(null);
      // A write that never finishes
      (mockCacheService.set as Mock).mockReturnValue(
        new Promise<void>(() => undefined),
      );

      const result = await interceptor.intercept(
        mockExecutionContext as ExecutionContext,
        mockCallHandler as CallHandler,
      );

      await expect(firstValueFrom(result)).resolves.toBe('new_response');
    });

    describe('key and scope', () => {
      const request = (parts: Record<string, unknown>) =>
        (mockExecutionContext.switchToHttp as Mock).mockReturnValue({
          getRequest: () => ({
            method: 'GET',
            path: '/api/v1/users',
            query: {},
            ...parts,
          }),
        });

      beforeEach(() => {
        (mockReflector.get as Mock).mockImplementation((metadataKey: string) =>
          metadataKey === CACHE_METADATA_KEY ? {} : undefined,
        );
        (mockCacheService.get as Mock).mockResolvedValue(null);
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
          mockCacheService.get as Mock<(key: string) => unknown>
        ).mock.calls.map(([key]) => key);
        expect(first).toBe(second);
        expect(first).toBe(
          cacheKey(
            'TestController:v1:GET /api/v1/users',
            '[["limit","10"],["page","1"]]',
          ),
        );
      });

      // Debt 157: the raw query was readable in MONITOR, SLOWLOG and SCAN
      it('should not put the query values in the key', async () => {
        request({ query: { search: 'fulano@x.com' } });
        await run();

        const [key] = (
          mockCacheService.get as Mock<(key: string) => unknown>
        ).mock.calls.map(([k]) => k);
        expect(key).toMatch(
          /^TestController:v1:GET \/api\/v1\/users:[a-f0-9]{64}$/,
        );
        expect(key).not.toContain('fulano');
      });

      it('should not put the user in the key', async () => {
        request({ user: { sub: 'user-1' } });
        await run();
        request({ user: { sub: 'user-2' } });
        await run();

        const keys = (
          mockCacheService.get as Mock<(key: string) => unknown>
        ).mock.calls.map(([key]) => key);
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
        (mockExecutionContext.getType as Mock).mockReturnValue('rpc');

        await expect(run()).resolves.toBe('new_response');
        expect(mockExecutionContext.switchToHttp).not.toHaveBeenCalled();
        expect(mockCacheService.get).not.toHaveBeenCalled();
      });
    });

    it('should skip the cache when the namespace version is unknown (Redis error)', async () => {
      (mockReflector.get as Mock).mockImplementation((metadataKey: string) =>
        metadataKey === CACHE_METADATA_KEY ? {} : undefined,
      );
      // Only the version read times out; the v0 entry from before an
      // invalidation would still answer
      (mockCacheService.getNamespaceVersion as Mock).mockResolvedValue(null);
      (mockCacheService.get as Mock).mockResolvedValue('stale_v0_response');

      const result = await interceptor.intercept(
        mockExecutionContext as ExecutionContext,
        mockCallHandler as CallHandler,
      );

      await expect(firstValueFrom(result)).resolves.toBe('new_response');
      expect(mockCallHandler.handle).toHaveBeenCalledTimes(1);
      expect(mockCacheService.get).not.toHaveBeenCalled();
      expect(mockCacheService.set).not.toHaveBeenCalled();
      expect(mockCacheService.acquireLock).not.toHaveBeenCalled();
    });

    describe('single-flight', () => {
      const KEY = cacheKey(
        'TestController:v1:GET /api/v1/users/123',
        '[["q","search"]]',
      );

      beforeEach(() => {
        (mockReflector.get as Mock).mockImplementation((metadataKey: string) =>
          metadataKey === CACHE_METADATA_KEY ? {} : undefined,
        );
        (mockCacheService.get as Mock).mockResolvedValue(null);
      });

      const run = async (): Promise<unknown> =>
        firstValueFrom(
          await interceptor.intercept(
            mockExecutionContext as ExecutionContext,
            mockCallHandler as CallHandler,
          ),
        );
      const burst = (size: number) => Array.from({ length: size }, () => run());

      it('should run the handler once for 20 concurrent misses on the same key', async () => {
        let finish!: (value: unknown) => void;
        const slow = new Promise((resolve) => (finish = resolve));
        (mockCallHandler.handle as Mock).mockReturnValue(defer(() => slow));

        const responses = burst(20);
        await new Promise((resolve) => setImmediate(resolve));
        finish({ id: 1 });
        const values = await Promise.all(responses);

        expect(mockCallHandler.handle).toHaveBeenCalledTimes(1);
        expect(values).toHaveLength(20);
        values.forEach((value) => expect(value).toEqual({ id: 1 }));
        expect(mockCacheService.set).toHaveBeenCalledTimes(1);
      });

      it('should reject all 20 callers on a failure, cache nothing and retry on the next call', async () => {
        (mockCallHandler.handle as Mock).mockReturnValueOnce(
          throwError(() => new Error('db down')),
        );

        const results = await Promise.allSettled(burst(20));

        expect(mockCallHandler.handle).toHaveBeenCalledTimes(1);
        results.forEach((result) =>
          expect(result).toMatchObject({
            status: 'rejected',
            reason: new Error('db down'),
          }),
        );
        expect(mockCacheService.set).not.toHaveBeenCalled();

        await expect(run()).resolves.toBe('new_response');
        expect(mockCallHandler.handle).toHaveBeenCalledTimes(2);
      });

      it('should take lock:<key>, store the response, then release the lock', async () => {
        (mockCacheService.acquireLock as Mock).mockResolvedValue('token');

        await expect(run()).resolves.toBe('new_response');
        await new Promise((resolve) => setImmediate(resolve));

        expect(mockCacheService.acquireLock).toHaveBeenCalledWith(
          `lock:${KEY}`,
          5000,
        );
        expect(mockCacheService.set).toHaveBeenCalledWith(
          KEY,
          'new_response',
          60,
        );
        expect(mockCacheService.releaseLock).toHaveBeenCalledWith(
          `lock:${KEY}`,
          'token',
        );
      });

      it('should release the lock when the handler fails', async () => {
        (mockCacheService.acquireLock as Mock).mockResolvedValue('token');
        (mockCallHandler.handle as Mock).mockReturnValue(
          throwError(() => new Error('db down')),
        );

        await expect(run()).rejects.toThrow('db down');
        expect(mockCacheService.releaseLock).toHaveBeenCalledWith(
          `lock:${KEY}`,
          'token',
        );
      });

      it('should poll the key and return its value when another instance holds the lock', async () => {
        (mockCacheService.acquireLock as Mock).mockResolvedValue(false);
        (mockCacheService.waitFor as Mock).mockResolvedValue('from_other');

        await expect(run()).resolves.toBe('from_other');
        expect(mockCacheService.waitFor).toHaveBeenCalledWith(KEY, 3000, 50);
        expect(mockCallHandler.handle).not.toHaveBeenCalled();
        expect(mockCacheService.set).not.toHaveBeenCalled();
      });

      it('should fail open to the handler when the wait runs out', async () => {
        (mockCacheService.acquireLock as Mock).mockResolvedValue(false);
        (mockCacheService.waitFor as Mock).mockResolvedValue(null);

        await expect(run()).resolves.toBe('new_response');
        await new Promise((resolve) => setImmediate(resolve));
        expect(mockCallHandler.handle).toHaveBeenCalledTimes(1);
        expect(mockCacheService.releaseLock).not.toHaveBeenCalled();
      });
    });
  });
});
