import { Test, type TestingModule } from '@nestjs/testing';
import { LifecycleService } from './lifecycle.service';
import { shutdownOtel } from '../../tracing';
import { getLoggerToken } from 'nestjs-pino';

jest.mock('../../tracing', () => ({
  shutdownOtel: jest.fn(),
}));

describe('LifecycleService', () => {
  let service: LifecycleService;
  let loggerLogSpy: jest.Mock;
  let loggerErrorSpy: jest.Mock;

  beforeEach(async () => {
    loggerLogSpy = jest.fn();
    loggerErrorSpy = jest.fn();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LifecycleService,
        {
          provide: getLoggerToken(LifecycleService.name),
          useValue: { info: loggerLogSpy, error: loggerErrorSpy },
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
