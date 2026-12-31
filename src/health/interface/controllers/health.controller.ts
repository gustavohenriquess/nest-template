import { Controller, Get, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiKey } from '@/core/auth/decorators/api-key.decorator';
import { Public } from '@/core/auth/decorators/public.decorator';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiExtraModels,
} from '@nestjs/swagger';
import {
  HealthCheckService,
  HealthCheck,
  type HealthCheckResult,
} from '@nestjs/terminus';
import {
  HEALTH_INTEGRATIONS,
  type HealthIntegrations,
} from '@/health/application/ports/health-integrations.port';
import { MemoryHealthIndicator } from '@/health/infrastructure/indicators/memory.health-indicator';
import { ResponseMeta } from '@/core/decorators/response-meta.decorator';
import { ErrorResponseDto, BaseResponseDto } from '@/core/dto/api-response.dto';

@ApiTags('Health')
@ApiExtraModels(BaseResponseDto, ErrorResponseDto)
// Named throttlers must be skipped explicitly: a bare @SkipThrottle() only skips 'default'
@SkipThrottle({ global: true, authenticated: true })
@Controller({
  path: 'health',
  version: '1',
})
export class HealthController {
  private readonly health: HealthCheckService;
  private readonly memory: MemoryHealthIndicator;
  private readonly integrations: HealthIntegrations;
  private readonly heapLimitBytes: number;
  private readonly rssLimitBytes: number;

  constructor(
    health: HealthCheckService,
    memory: MemoryHealthIndicator,
    @Inject(HEALTH_INTEGRATIONS) integrations: HealthIntegrations,
    configService: ConfigService,
  ) {
    this.health = health;
    this.memory = memory;
    this.integrations = integrations;
    const MB = 1024 * 1024;
    this.heapLimitBytes =
      (configService.get<number>('HEALTH_MEMORY_HEAP_MB') ?? 512) * MB;
    this.rssLimitBytes =
      (configService.get<number>('HEALTH_MEMORY_RSS_MB') ?? 1024) * MB;
  }

  @Public()
  @Get()
  @HealthCheck({ swaggerDocumentation: false })
  @ApiOperation({ summary: 'Check basic system health' })
  @ApiResponse({
    status: 200,
    description: 'System is healthy',
    type: BaseResponseDto,
  })
  @ApiResponse({
    status: 503,
    description: 'System is unhealthy',
    type: ErrorResponseDto,
  })
  @ResponseMeta({ module: 'health', severity: 'low' })
  checkHealth(): Promise<HealthCheckResult> {
    return this.health.check([
      () => this.memory.checkHeap('memory_heap', this.heapLimitBytes),
      () => this.memory.checkRSS('memory_rss', this.rssLimitBytes),
    ]);
  }

  @ApiKey('HEALTH_API_KEY')
  @Get('integrations')
  @HealthCheck({ swaggerDocumentation: false })
  @ApiOperation({
    summary: 'Check health of all integrations (DB, GCP, etc.)',
  })
  @ApiResponse({
    status: 200,
    description: 'All integrations are healthy',
    type: BaseResponseDto,
  })
  @ApiResponse({
    status: 503,
    description: 'One or more integrations are unhealthy',
    type: ErrorResponseDto,
  })
  @ApiResponse({ status: 401, description: 'Invalid or missing API key' })
  @ResponseMeta({ module: 'health', severity: 'high' })
  async checkIntegrations(): Promise<HealthCheckResult> {
    return this.health.check(this.integrations.getIndicators());
  }
}
