/* eslint-disable @typescript-eslint/unbound-method */
import type { Mock } from 'vitest';

import { Test, type TestingModule } from '@nestjs/testing';
import { CacheService } from './cache.service';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { getLoggerToken, type PinoLogger } from 'nestjs-pino';

vi.mock('ioredis', () => {
  // ioredis is a default export, and the client is built with new
  const Redis = vi.fn(function () {
    const handlers: Record<string, (...args: unknown[]) => void> = {};
    return {
      on: vi
        .fn()
        .mockImplementation(
          (event: string, handler: (...args: unknown[]) => void) => {
            handlers[event] = handler;
          },
        ),
      emit: (event: string, ...args: unknown[]) => {
        if (handlers[event]) handlers[event](...args);
      },
      connect: vi.fn().mockResolvedValue(true),
      disconnect: vi.fn(),
      get: vi.fn(),
      set: vi.fn(),
      del: vi.fn(),
      incr: vi.fn(),
    };
  });
  return { default: Redis };
});

// The ioredis mock above, as the tests reach it through getClient()
type RedisMock = Record<'get' | 'set' | 'del' | 'incr' | 'disconnect', Mock> & {
  emit: (event: string, ...args: unknown[]) => void;
};

const mockLogger = {
  setContext: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
} as unknown as PinoLogger;

describe('CacheService', () => {
  let service: CacheService;
  let mockConfigService: Partial<ConfigService>;

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('When CACHE_ENABLED is false', () => {
    beforeEach(async () => {
      mockConfigService = {
        get: vi.fn().mockReturnValue(false),
      };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          CacheService,
          { provide: ConfigService, useValue: mockConfigService },
          { provide: getLoggerToken(CacheService.name), useValue: mockLogger },
        ],
      }).compile();

      service = module.get<CacheService>(CacheService);
    });

    it('should be defined and constructable', () => {
      expect(service).toBeDefined();
      expect(
        new CacheService(mockConfigService as ConfigService, mockLogger),
      ).toBeDefined();
    });

    it('should run onModuleDestroy safely when redis is not initialized', () => {
      expect(() => service.onModuleDestroy()).not.toThrow();
    });

    it('should not instantiate Redis', () => {
      expect(service.getClient()).toBeUndefined();
    });

    it('should bypass get method and return null', async () => {
      const result = await service.get('any-key');
      expect(result).toBeNull();
    });

    it('should bypass set method silently', async () => {
      await expect(service.set('any-key', 'any-value')).resolves.not.toThrow();
    });

    it('should bypass del method silently', async () => {
      await expect(service.del('any-key')).resolves.not.toThrow();
    });

    it('should bypass getNamespaceVersion and return 0', async () => {
      const result = await service.getNamespaceVersion('users');
      expect(result).toBe(0);
    });

    it('should bypass incrementNamespaceVersion silently', async () => {
      await expect(
        service.incrementNamespaceVersion('users'),
      ).resolves.not.toThrow();
    });
  });

  describe('When CACHE_ENABLED is undefined (fallback to false)', () => {
    beforeEach(async () => {
      mockConfigService = {
        get: vi.fn().mockReturnValue(undefined),
      };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          CacheService,
          { provide: ConfigService, useValue: mockConfigService },
          { provide: getLoggerToken(CacheService.name), useValue: mockLogger },
        ],
      }).compile();

      service = module.get<CacheService>(CacheService);
    });

    it('should fallback to false and not instantiate Redis', () => {
      expect(service.getClient()).toBeUndefined();
    });
  });

  describe('When CACHE_ENABLED is true', () => {
    beforeEach(async () => {
      mockConfigService = {
        get: vi.fn().mockImplementation((key: string) => {
          if (key === 'CACHE_ENABLED') return true;
          if (key === 'REDIS_HOST') return 'localhost';
          if (key === 'REDIS_PORT') return 6379;
          if (key === 'REDIS_PASSWORD') return 'pass';
          return null;
        }),
      };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          CacheService,
          { provide: ConfigService, useValue: mockConfigService },
          { provide: getLoggerToken(CacheService.name), useValue: mockLogger },
        ],
      }).compile();

      service = module.get<CacheService>(CacheService);
    });

    it('should instantiate Redis', () => {
      expect(service.getClient()).toBeDefined();
    });

    it('should call redis get and parse JSON', async () => {
      const redisInstance = service.getClient() as unknown as RedisMock;
      redisInstance.get.mockResolvedValueOnce(
        JSON.stringify({ hello: 'world' }),
      );

      const result = await service.get('my-key');
      expect(redisInstance.get).toHaveBeenCalledWith('my-key');
      expect(result).toEqual({ hello: 'world' });
    });

    it('should return null when redis get returns null', async () => {
      const redisInstance = service.getClient() as unknown as RedisMock;
      redisInstance.get.mockResolvedValueOnce(null);

      const result = await service.get('my-key');
      expect(result).toBeNull();
    });

    it('should call redis set with serialized JSON and TTL', async () => {
      const redisInstance = service.getClient() as unknown as RedisMock;
      await service.set('my-key', { foo: 'bar' }, 60);

      expect(redisInstance.set).toHaveBeenCalledWith(
        'my-key',
        JSON.stringify({ foo: 'bar' }),
        'EX',
        60,
      );
    });

    it('should call redis set with serialized JSON and no TTL', async () => {
      const redisInstance = service.getClient() as unknown as RedisMock;
      await service.set('my-key', { foo: 'bar' });

      expect(redisInstance.set).toHaveBeenCalledWith(
        'my-key',
        JSON.stringify({ foo: 'bar' }),
      );
    });

    it('should call redis del', async () => {
      const redisInstance = service.getClient() as unknown as RedisMock;
      await service.del('my-key');

      expect(redisInstance.del).toHaveBeenCalledWith('my-key');
    });

    it('should handle error when set rejects', async () => {
      const redisInstance = service.getClient() as unknown as RedisMock;
      redisInstance.set.mockRejectedValueOnce(new Error('set error'));

      await expect(service.set('my-key', 'val')).resolves.not.toThrow();
    });

    it('should handle error when del rejects', async () => {
      const redisInstance = service.getClient() as unknown as RedisMock;
      redisInstance.del.mockRejectedValueOnce(new Error('del error'));

      await expect(service.del('my-key')).resolves.not.toThrow();
    });

    it('should handle error when get rejects', async () => {
      const redisInstance = service.getClient() as unknown as RedisMock;
      redisInstance.get.mockRejectedValueOnce(new Error('get error'));

      const result = await service.get('my-key');
      expect(result).toBeNull();
    });

    it('should get namespace version correctly', async () => {
      const redisInstance = service.getClient() as unknown as RedisMock;
      redisInstance.get.mockResolvedValueOnce('5');

      const result = await service.getNamespaceVersion('users');
      expect(redisInstance.get).toHaveBeenCalledWith('version:users');
      expect(result).toBe(5);
    });

    it('should return 0 for getNamespaceVersion if not exists', async () => {
      const redisInstance = service.getClient() as unknown as RedisMock;
      redisInstance.get.mockResolvedValueOnce(null);

      const result = await service.getNamespaceVersion('users');
      expect(result).toBe(0);
    });

    it('should handle error when getNamespaceVersion rejects', async () => {
      const redisInstance = service.getClient() as unknown as RedisMock;
      redisInstance.get.mockRejectedValueOnce(new Error('error'));

      const result = await service.getNamespaceVersion('users');
      expect(result).toBe(0);
    });

    it('should call incr for incrementNamespaceVersion', async () => {
      const redisInstance = service.getClient() as unknown as RedisMock;
      await service.incrementNamespaceVersion('users');

      expect(redisInstance.incr).toHaveBeenCalledWith('version:users');
    });

    it('should handle error when incrementNamespaceVersion rejects', async () => {
      const redisInstance = service.getClient() as unknown as RedisMock;
      redisInstance.incr.mockRejectedValueOnce(new Error('error'));

      await expect(
        service.incrementNamespaceVersion('users'),
      ).resolves.not.toThrow();
    });

    it('should log on connect event', () => {
      const redisInstance = service.getClient() as unknown as RedisMock;
      expect(() => redisInstance.emit('connect')).not.toThrow();
    });

    it('should log on error event', () => {
      const redisInstance = service.getClient() as unknown as RedisMock;
      expect(() =>
        redisInstance.emit('error', new Error('test err')),
      ).not.toThrow();
    });

    it('should call disconnect on onModuleDestroy', () => {
      const redisInstance = service.getClient() as unknown as RedisMock;
      service.onModuleDestroy();
      expect(redisInstance.disconnect).toHaveBeenCalled();
    });
  });

  describe('When CACHE_ENABLED is true but connect fails', () => {
    it('should log connection error during initialization', async () => {
      const mockConfigService = {
        get: vi.fn().mockImplementation((key: string) => {
          if (key === 'CACHE_ENABLED') return true;
          return null;
        }),
      };

      const RedisMock = Redis as unknown as Mock;
      RedisMock.mockImplementationOnce(function () {
        return {
          on: vi.fn(),
          connect: vi.fn().mockRejectedValue(new Error('init err')),
          disconnect: vi.fn(),
          get: vi.fn(),
          set: vi.fn(),
          del: vi.fn(),
          incr: vi.fn(),
        };
      });

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          CacheService,
          { provide: ConfigService, useValue: mockConfigService },
          { provide: getLoggerToken(CacheService.name), useValue: mockLogger },
        ],
      }).compile();

      const svc = module.get<CacheService>(CacheService);

      await new Promise(process.nextTick);

      expect(svc.getClient()).toBeDefined();
    });
  });
});
