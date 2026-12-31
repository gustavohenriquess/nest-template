import type { Mock } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { LifecycleService } from './lifecycle.service';
import { shutdownOtel } from '@/tracing';
import { getLoggerToken } from 'nestjs-pino';

vi.mock('@/tracing', () => ({
  shutdownOtel: vi.fn(),
}));

describe('LifecycleService', () => {
  let service: LifecycleService;
  let loggerLogSpy: Mock;
  let loggerErrorSpy: Mock;
  let loggerWarnSpy: Mock;

  beforeEach(async () => {
    loggerLogSpy = vi.fn();
    loggerErrorSpy = vi.fn();
    loggerWarnSpy = vi.fn();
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
    vi.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('onApplicationBootstrap', () => {
    afterEach(() => {
      delete process.env.OTEL_TRACES_SAMPLER;
    });

    it('warns about an unknown OTEL_TRACES_SAMPLER and keeps booting', () => {
      process.env.OTEL_TRACES_SAMPLER = 'parentbased_traceid_ratio';

      expect(() => service.onApplicationBootstrap()).not.toThrow();

      expect(loggerWarnSpy).toHaveBeenCalledWith(
        { OTEL_TRACES_SAMPLER: 'parentbased_traceid_ratio' },
        expect.stringContaining('Unknown OTEL_TRACES_SAMPLER'),
      );
    });

    it.each([undefined, 'parentbased_traceidratio'])(
      'stays quiet when OTEL_TRACES_SAMPLER is %p',
      (sampler) => {
        if (sampler) process.env.OTEL_TRACES_SAMPLER = sampler;

        service.onApplicationBootstrap();

        expect(loggerWarnSpy).not.toHaveBeenCalled();
      },
    );
  });

  describe('onApplicationShutdown', () => {
    it('should shutdown otelSDK successfully', async () => {
      (shutdownOtel as Mock).mockResolvedValue(undefined);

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
      (shutdownOtel as Mock).mockRejectedValue(error);

      await service.onApplicationShutdown();

      expect(shutdownOtel).toHaveBeenCalled();
      expect(loggerErrorSpy).toHaveBeenCalledWith(
        { err: error },
        'Error shutting down OpenTelemetry SDK',
      );
    });

    it('stops waiting for the SDK after 5 s', async () => {
      vi.useFakeTimers();
      try {
        (shutdownOtel as Mock).mockReturnValue(new Promise(() => {}));

        const shutdown = service.onApplicationShutdown('SIGTERM');
        await vi.advanceTimersByTimeAsync(4999);
        expect(loggerWarnSpy).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        await shutdown;

        expect(loggerWarnSpy).toHaveBeenCalledWith(
          { timeoutMs: 5000 },
          'OpenTelemetry SDK shutdown timed out',
        );
        expect(loggerLogSpy).not.toHaveBeenCalledWith(
          'OpenTelemetry SDK shut down successfully',
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it('should skip signal logging if not provided', async () => {
      (shutdownOtel as Mock).mockResolvedValue(undefined);

      await service.onApplicationShutdown();

      expect(shutdownOtel).toHaveBeenCalled();
      expect(loggerLogSpy).not.toHaveBeenCalledWith(
        expect.anything(),
        'Received shutdown signal',
      );
    });
  });
});
