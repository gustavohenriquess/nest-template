import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TokenIssuerService } from '@/auth/application/services/token-issuer.service';
import {
  SESSION_REPOSITORY,
  type SessionRepository,
  type LoginAuditStatus,
} from '@/auth/domain/repositories';
import { LoginAttemptedEvent } from '@/auth/domain/events';
import {
  EVENT_PUBLISHER,
  type EventPublisher,
} from '@/core/events/event-publisher.port';
import {
  AUTH_TOKEN_TTL,
  type AuthTokenTtl,
} from '@/auth/domain/auth-token-ttl';
import type { User } from '@/users/domain/entities/user.entity';

const DEFAULT_MAX_ACTIVE_SESSIONS = 5;

export interface LoginMetadata {
  deviceName?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface LoginTokens {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: Date;
  refreshTokenExpiresAt: Date;
}

/** The end of every login (password or social): session, tokens and audit. */
@Injectable()
export class SessionOpenerService {
  constructor(
    @Inject(SESSION_REPOSITORY)
    private readonly sessionRepository: SessionRepository,
    private readonly tokenIssuer: TokenIssuerService,
    private readonly configService: ConfigService,
    @Inject(EVENT_PUBLISHER)
    private readonly eventPublisher: EventPublisher,
    @InjectPinoLogger(SessionOpenerService.name)
    private readonly logger: PinoLogger,
    @Inject(AUTH_TOKEN_TTL)
    private readonly tokenTtl: AuthTokenTtl,
  ) {}

  audit(
    status: LoginAuditStatus,
    userId: string | null,
    jti: string | null,
    metadata?: LoginMetadata,
  ): void {
    // Fire and forget: the audit write must not slow down or break the login
    this.eventPublisher
      .publish(
        new LoginAttemptedEvent({
          userId,
          ipAddress: metadata?.ipAddress ?? null,
          userAgent: metadata?.userAgent ?? null,
          status,
          jti,
        }),
      )
      .catch((error: unknown) => {
        this.logger.error({ err: error }, 'Failed to publish login event');
      });
  }

  /**
   * Opens a device session within AUTH_MAX_ACTIVE_SESSIONS and issues its
   * tokens. Returns null, opening nothing, when the user is no longer active
   * or, given verifiedPasswordHash, the password changed since the check.
   */
  async open(
    user: User,
    metadata?: LoginMetadata,
    verifiedPasswordHash?: string,
  ): Promise<LoginTokens | null> {
    const userId = user.id.toString();
    const maxActiveSessions =
      this.configService.get<number>('AUTH_MAX_ACTIVE_SESSIONS') ??
      DEFAULT_MAX_ACTIVE_SESSIONS;
    const jti = randomUUID();
    const created = await this.sessionRepository.createWithinLimit(
      {
        userId,
        currentJti: jti,
        deviceName: metadata?.deviceName ?? null,
        ipAddress: metadata?.ipAddress ?? null,
        userAgent: metadata?.userAgent ?? null,
        expiresAt: new Date(Date.now() + this.tokenTtl.refreshTokenMs),
      },
      {
        maxActiveSessions,
        revokedAccessExpiresAt: new Date(
          Date.now() + this.tokenTtl.accessTokenMs,
        ),
        verifiedPasswordHash,
      },
    );
    if (!created) {
      return null;
    }
    const { session, evictedSessionIds } = created;

    if (evictedSessionIds.length > 0) {
      this.logger.info(
        {
          userId,
          evictedCount: evictedSessionIds.length,
          maxActiveSessions,
        },
        'Evicted oldest active sessions due to AUTH_MAX_ACTIVE_SESSIONS limit',
      );
    }

    const {
      accessToken,
      refreshToken,
      accessTokenExpiresAt,
      refreshTokenExpiresAt,
    } = await this.tokenIssuer.issue({
      user,
      sessionId: session.id.toString(),
      jti,
    });

    this.audit('SUCCESS', userId, jti, metadata);

    return {
      accessToken,
      refreshToken,
      accessTokenExpiresAt,
      refreshTokenExpiresAt,
    };
  }
}
