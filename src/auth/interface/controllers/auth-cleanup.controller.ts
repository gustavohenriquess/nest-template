import { Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiKey } from '@/core/auth/decorators/api-key.decorator';
import { AuthCleanupService } from '@/auth/application/services/auth-cleanup.service';

@ApiTags('Auth')
@Controller({
  path: 'auth',
  version: '1',
})
export class AuthCleanupController {
  constructor(private readonly authCleanupService: AuthCleanupService) {}

  @ApiKey('CLEANUP_API_KEY')
  @Post('cleanup')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Manually trigger expired auth tokens cleanup' })
  @ApiResponse({ status: 200, description: 'Cleanup executed successfully' })
  @ApiResponse({
    status: 401,
    description: 'Invalid or missing cleanup API key',
  })
  async cleanup(): Promise<{ deletedCount: number }> {
    const deletedCount = await this.authCleanupService.runCleanup();
    return { deletedCount };
  }
}
