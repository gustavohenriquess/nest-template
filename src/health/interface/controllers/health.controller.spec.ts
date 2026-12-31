import type { Mocked } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { API_KEY_ENV_KEY } from '@/core/auth/decorators/api-key.decorator';
import { HealthController } from './health.controller';
import {
  HealthCheckService,
  type HealthCheckResult,
  type HealthIndicatorFunction,
} from '@nestjs/terminus';
import { MemoryHealthIndicator } from '@/health/infrastructure/indicators/memory.health-indicator';
import {
  HEALTH_INTEGRATIONS,
  type HealthIntegrations,
} from '@/health/application/ports/health-integrations.port';

describe('HealthController', () => {
  let controller: HealthController;
  let health: Mocked<HealthCheckService>;
  let integrations: Mocked<HealthIntegrations>;
  let moduleRef: TestingModule;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        {
          provide: HealthCheckService,
          useValue: { check: vi.fn() },
        },
        {
          provide: MemoryHealthIndicator,
          useValue: { checkHeap: vi.fn(), checkRSS: vi.fn() },
        },
        {
          provide: HEALTH_INTEGRATIONS,
          useValue: { getIndicators: vi.fn().mockReturnValue([]) },
        },
        { provide: ConfigService, useValue: { get: vi.fn() } },
      ],
    }).compile();

    moduleRef = module;
    controller = module.get(HealthController);
    health = module.get(HealthCheckService);
    integrations = module.get(HEALTH_INTEGRATIONS);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('checkHealth', () => {
    it('should call health.check with memory indicators', async () => {
      const mockResult = { status: 'ok', details: {} } as HealthCheckResult;
      health.check.mockImplementation(
        async (fns: HealthIndicatorFunction[]) => {
          for (const fn of fns) await (fn as () => unknown)();
          return mockResult;
        },
      );

      const result = await controller.checkHealth();

      expect(result).toEqual(mockResult);

      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(health.check).toHaveBeenCalled();
    });

    it('should check memory against the configured limits', async () => {
      const memory = { checkHeap: vi.fn(), checkRSS: vi.fn() };
      const config = {
        get: (key: string) => ({ HEALTH_MEMORY_HEAP_MB: 256 })[key],
      } as unknown as ConfigService;
      const configured = new HealthController(
        health,
        memory as unknown as MemoryHealthIndicator,
        integrations,
        config,
      );
      health.check.mockImplementation(
        async (fns: HealthIndicatorFunction[]) => {
          for (const fn of fns) await (fn as () => unknown)();
          return { status: 'ok', details: {} } as HealthCheckResult;
        },
      );

      await configured.checkHealth();

      const MB = 1024 * 1024;
      expect(memory.checkHeap).toHaveBeenCalledWith('memory_heap', 256 * MB);
      expect(memory.checkRSS).toHaveBeenCalledWith('memory_rss', 1024 * MB);
    });
  });

  describe('checkIntegrations', () => {
    it('should be protected by @ApiKey(HEALTH_API_KEY)', () => {
      const handler = Object.getOwnPropertyDescriptor(
        HealthController.prototype,
        'checkIntegrations',
      )?.value as object;

      expect(Reflect.getMetadata(API_KEY_ENV_KEY, handler)).toBe(
        'HEALTH_API_KEY',
      );
    });

    it('should call health.check with integration service indicators', async () => {
      const mockResult = { status: 'ok', details: {} } as HealthCheckResult;
      const mockIndicators = [vi.fn()];
      integrations.getIndicators.mockReturnValue(mockIndicators);

      health.check.mockResolvedValue(mockResult);

      const result = await controller.checkIntegrations();

      expect(result).toEqual(mockResult);

      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(health.check).toHaveBeenCalledWith(mockIndicators);
    });
  });

  describe('OpenAPI', () => {
    // @HealthCheck() would document the bare Terminus result, but the
    // response goes out in the { meta, data } / { meta, error } envelope
    it('documents the response envelope, not the Terminus result', async () => {
      const app = moduleRef.createNestApplication({ logger: false });
      await app.init();
      const document = SwaggerModule.createDocument(
        app,
        new DocumentBuilder().build(),
      );
      await app.close();

      for (const path of ['/health', '/health/integrations']) {
        const { responses } = document.paths[path].get!;
        expect(responses['200']).toMatchObject({
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/BaseResponseDto' },
            },
          },
        });
        expect(responses['503']).toMatchObject({
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ErrorResponseDto' },
            },
          },
        });
      }
      expect(Object.keys(document.components!.schemas!)).not.toContain(
        'TerminusHealthCheckResult',
      );
    });
  });
});
