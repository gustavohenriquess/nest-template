import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AuthCleanupService } from '@/auth/application/services/auth-cleanup.service';

@Injectable()
export class AuthCleanupScheduler {
  constructor(private readonly authCleanupService: AuthCleanupService) {}

  @Cron(CronExpression.EVERY_HOUR, { name: 'auth-token-cleanup' })
  async handle(): Promise<void> {
    await this.authCleanupService.runCleanup();
  }
}
