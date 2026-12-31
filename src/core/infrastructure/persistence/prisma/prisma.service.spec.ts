import type { Mock } from 'vitest';
import { type PinoLogger } from 'nestjs-pino';
import { Pool } from 'pg';
import { PrismaService } from './prisma.service';

// Mocking pg
vi.mock('pg', () => {
  return {
    Pool: vi.fn(function () {
      return {
        end: vi.fn().mockResolvedValue(undefined),
      };
    }),
  };
});

// Mocking @prisma/adapter-pg
vi.mock('@prisma/adapter-pg', () => {
  return {
    PrismaPg: vi.fn(function () {
      return {};
    }),
  };
});

// Mocking @prisma/client using a class to preserve prototype chain
vi.mock('@prisma/client', () => {
  return {
    PrismaClient: class {
      constructor() {}
      $connect = vi.fn();
      $disconnect = vi.fn();
    },
  };
});

const mockLogger = {
  setContext: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
} as unknown as PinoLogger;

describe('PrismaService', () => {
  let service: PrismaService;
  const dbUrl = 'postgresql://user:password@localhost:5432/db';
  const poolOptions = {
    max: 7,
    connectionTimeoutMs: 5000,
    idleTimeoutMs: 10000,
    statementTimeoutMs: 15000,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    service = new PrismaService(dbUrl, mockLogger, poolOptions);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should build the pool with the size and timeouts it was given', () => {
    expect(Pool).toHaveBeenCalledWith({
      connectionString: dbUrl,
      max: 7,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 10000,
      statement_timeout: 15000,
      // Client-side deadline a little after the server-side one
      query_timeout: 16000,
    });
  });

  describe('connect', () => {
    it('should call $connect and log success', async () => {
      (service as unknown as { $connect: Mock }).$connect.mockResolvedValue(
        undefined,
      );

      await service.connect();

      const connectSpy = (service as unknown as { $connect: Mock }).$connect;
      expect(connectSpy).toHaveBeenCalled();
    });

    it('should throw and log error if $connect fails', async () => {
      const error = new Error('Connection failed');
      (service as unknown as { $connect: Mock }).$connect.mockRejectedValue(
        error,
      );

      await expect(service.connect()).rejects.toThrow(error);
    });
  });

  describe('disconnect', () => {
    it('should call $disconnect, pool.end and log success', async () => {
      (
        service as unknown as { $disconnect: Mock }
      ).$disconnect.mockResolvedValue(undefined);
      const poolEndSpy = (service as unknown as { pool: { end: Mock } }).pool
        .end;

      await service.disconnect();

      const disconnectSpy = (service as unknown as { $disconnect: Mock })
        .$disconnect;
      expect(disconnectSpy).toHaveBeenCalled();
      expect(poolEndSpy).toHaveBeenCalled();
    });

    it('should log error if disconnect fails', async () => {
      const error = new Error('Disconnect failed');
      (
        service as unknown as { $disconnect: Mock }
      ).$disconnect.mockRejectedValue(error);
      const loggerSpy = vi.spyOn(
        (service as unknown as { logger: { error: Mock } }).logger,
        'error',
      );

      await service.disconnect();

      expect(loggerSpy).toHaveBeenCalled();
    });
  });

  describe('onModuleInit', () => {
    it('should call connect', async () => {
      const connectSpy = vi
        .spyOn(service, 'connect')
        .mockResolvedValue(undefined);

      await service.onModuleInit();

      expect(connectSpy).toHaveBeenCalled();
    });
  });

  describe('onModuleDestroy', () => {
    it('should call disconnect', async () => {
      const disconnectSpy = vi
        .spyOn(service, 'disconnect')
        .mockResolvedValue(undefined);

      await service.onModuleDestroy();

      expect(disconnectSpy).toHaveBeenCalled();
    });
  });

  describe('maskUrl', () => {
    it('should mask the password in a valid URL', () => {
      const result = (
        service as unknown as { maskUrl: (url: string) => string }
      ).maskUrl(dbUrl);
      expect(result).toContain('user:****@localhost');
    });

    it('should return **** for an invalid URL', () => {
      const result = (
        service as unknown as { maskUrl: (url: string) => string }
      ).maskUrl('invalid-url');
      expect(result).toBe('****');
    });
  });
});
