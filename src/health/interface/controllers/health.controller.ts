import { Controller, Get, Inject } from '@nestjs/common';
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
  MemoryHealthIndicator,
} from '@nestjs/terminus';
import {
  HEALTH_INTEGRATIONS,
  type HealthIntegrations,
} from '../../application/ports/health-integrations.port';
import { ResponseMeta } from '@/core/decorators/response-meta.decorator';
import { ErrorResponseDto, BaseResponseDto } from '@/core/dto/api-response.dto';

/* istanbul ignore next */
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

  constructor(
    health: HealthCheckService,
    memory: MemoryHealthIndicator,
    @Inject(HEALTH_INTEGRATIONS) integrations: HealthIntegrations,
  ) {
    this.health = health;
    this.memory = memory;
    this.integrations = integrations;
  }

  @Public()
  @Get()
  @HealthCheck()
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
  handle() {
    return this.health.check([
      () => this.memory.checkHeap('memory_heap', 8000 * 1024 * 1024),
      () => this.memory.checkRSS('memory_rss', 8000 * 1024 * 1024),
    ]);
  }

  @ApiKey('HEALTH_API_KEY')
  @Get('integrations')
  @HealthCheck()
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
  async handleIntegrations() {
    return this.health.check(this.integrations.getIndicators());
  }
}
