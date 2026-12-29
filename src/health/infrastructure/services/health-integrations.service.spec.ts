import { Test, type TestingModule } from '@nestjs/testing';
import { HealthIntegrationsService } from './health-integrations.service';
import { PrismaHealthIndicator } from '@/health/infrastructure/indicators/prisma.health-indicator';
import { PubSubHealthIndicator } from '@/health/infrastructure/indicators/pubsub.health-indicator';
import { BigQueryHealthIndicator } from '@/health/infrastructure/indicators/bigquery.health-indicator';
import { StorageHealthIndicator } from '@/health/infrastructure/indicators/storage.health-indicator';
import { RedisHealthIndicator } from '@/health/infrastructure/indicators/redis.health-indicator';
import { ConfigService } from '@nestjs/config';

describe('HealthIntegrationsService', () => {
  let service: HealthIntegrationsService;
  let prismaIndicator: PrismaHealthIndicator;
  let configService: ConfigService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        HealthIntegrationsService,
        {
          provide: PrismaHealthIndicator,
          useValue: { isHealthy: jest.fn().mockResolvedValue({}) },
        },
        {
          provide: PubSubHealthIndicator,
          useValue: { isHealthy: jest.fn().mockResolvedValue({}) },
        },
        {
          provide: BigQueryHealthIndicator,
          useValue: { isHealthy: jest.fn().mockResolvedValue({}) },
        },
        {
          provide: StorageHealthIndicator,
          useValue: { isHealthy: jest.fn().mockResolvedValue({}) },
        },
        {
          provide: RedisHealthIndicator,
          useValue: { isHealthy: jest.fn().mockResolvedValue({}) },
        },
        {
          provide: ConfigService,
          useValue: { get: jest.fn().mockReturnValue(true) },
        },
      ],
    }).compile();

    service = module.get<HealthIntegrationsService>(HealthIntegrationsService);
    prismaIndicator = module.get<PrismaHealthIndicator>(PrismaHealthIndicator);
    configService = module.get<ConfigService>(ConfigService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should return 5 indicator functions when cache is enabled', () => {
    const indicators = service.getIndicators();
    expect(indicators).toHaveLength(5);
    indicators.forEach((fn) => expect(typeof fn).toBe('function'));
  });

  it('should call indicators correctly when functions are executed', async () => {
    const indicators = service.getIndicators();
    for (const fn of indicators) {
      await fn();
    }
    // eslint-disable-next-line @typescript-eslint/unbound-method
    expect(prismaIndicator.isHealthy).toHaveBeenCalledWith('prisma_default');
  });

  it('should return only prisma indicator when other integrations are disabled', () => {
    // We already have configService from beforeEach
    jest.spyOn(configService, 'get').mockReturnValue(false);

    const indicators = service.getIndicators();
    expect(indicators).toHaveLength(1);
  });
});
