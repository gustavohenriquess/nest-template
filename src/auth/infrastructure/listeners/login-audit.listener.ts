import { Inject, Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import {
  LOGIN_AUDIT_REPOSITORY,
  type LoginAuditRepository,
} from '@/auth/domain/repositories';
import {
  LOGIN_ATTEMPTED_EVENT,
  LoginAttemptedEvent,
} from '@/auth/domain/events';

@Injectable()
export class LoginAuditListener {
  constructor(
    @Inject(LOGIN_AUDIT_REPOSITORY)
    private readonly loginAuditRepository: LoginAuditRepository,
    @InjectPinoLogger(LoginAuditListener.name)
    private readonly logger: PinoLogger,
  ) {}

  @OnEvent(LOGIN_ATTEMPTED_EVENT, { async: true })
  async handleLoginAttempted(event: LoginAttemptedEvent): Promise<void> {
    try {
      await this.loginAuditRepository.logAttempt({
        userId: event.userId,
        ipAddress: event.ipAddress,
        userAgent: event.userAgent,
        status: event.status,
        jti: event.jti,
      });
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Unknown error';
      this.logger.error(
        {
          err: error,
          userId: event.userId,
          status: event.status,
          jti: event.jti,
        },
        `Failed to persist login audit record: ${errorMessage}`,
      );
    }
  }
}
