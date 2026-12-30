import { Test, type TestingModule } from '@nestjs/testing';
import { LifecycleService } from './lifecycle.service';
import { shutdownOtel } from '@/tracing';
import { getLoggerToken } from 'nestjs-pino';

jest.mock('@/tracing', () => ({
  shutdownOtel: jest.fn(),
}));

describe('LifecycleService', () => {
  let service: LifecycleService;
  let loggerLogSpy: jest.Mock;
  let loggerErrorSpy: jest.Mock;
  let loggerWarnSpy: jest.Mock;

  beforeEach(async () => {
    loggerLogSpy = jest.fn();
    loggerErrorSpy = jest.fn();
    loggerWarnSpy = jest.fn();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LifecycleService,
        {
          provide: getLoggerToken(LifecycleService.name),
          useValue: {
            info: loggerLogSpy,
            warn: loggerWarnSpy,
            error: loggerErrorSpy,
          },
        },
      ],
    }).compile();

    service = module.get<LifecycleService>(LifecycleService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('onApplicationShutdown', () => {
    it('should shutdown otelSDK successfully', async () => {
      (shutdownOtel as jest.Mock).mockResolvedValue(undefined);

      await service.onApplicationShutdown('SIGTERM');

      expect(shutdownOtel).toHaveBeenCalled();
      expect(loggerLogSpy).toHaveBeenCalledWith(
        { signal: 'SIGTERM' },
        'Received shutdown signal',
      );
      expect(loggerLogSpy).toHaveBeenCalledWith(
        'OpenTelemetry SDK shut down successfully',
      );
    });

    it('should log error when otelSDK shutdown fails', async () => {
      const error = new Error('Shutdown failed');
      (shutdownOtel as jest.Mock).mockRejectedValue(error);

      await service.onApplicationShutdown();

      expect(shutdownOtel).toHaveBeenCalled();
      expect(loggerErrorSpy).toHaveBeenCalledWith(
        { err: error },
        'Error shutting down OpenTelemetry SDK',
      );
    });

    it('stops waiting for the SDK after 5 s', async () => {
      jest.useFakeTimers();
      try {
        (shutdownOtel as jest.Mock).mockReturnValue(new Promise(() => {}));

        const shutdown = service.onApplicationShutdown('SIGTERM');
        await jest.advanceTimersByTimeAsync(4999);
        expect(loggerWarnSpy).not.toHaveBeenCalled();
        await jest.advanceTimersByTimeAsync(1);
        await shutdown;

        expect(loggerWarnSpy).toHaveBeenCalledWith(
          { timeoutMs: 5000 },
          'OpenTelemetry SDK shutdown timed out',
        );
        expect(loggerLogSpy).not.toHaveBeenCalledWith(
          'OpenTelemetry SDK shut down successfully',
        );
      } finally {
        jest.useRealTimers();
      }
    });

    it('should skip signal logging if not provided', async () => {
      (shutdownOtel as jest.Mock).mockResolvedValue(undefined);

      await service.onApplicationShutdown();

      expect(shutdownOtel).toHaveBeenCalled();
      expect(loggerLogSpy).not.toHaveBeenCalledWith(
        expect.anything(),
        'Received shutdown signal',
      );
    });
  });
});
