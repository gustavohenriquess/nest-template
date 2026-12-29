import { randomUUID } from 'node:crypto';
import { Injectable, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TokenIssuerService } from '@/auth/application/services/token-issuer.service';
import {
  PASSWORD_HASHER,
  type PasswordHasher,
} from '@/users/domain/password-hasher';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '@/users/domain/repositories/user.repository';
import {
  REFRESH_TOKEN_REPOSITORY,
  type RefreshTokenRepository,
  SESSION_REPOSITORY,
  type SessionRepository,
  type LoginAuditStatus,
} from '@/auth/domain/repositories';
import {
  BLACKLIST_REPOSITORY,
  type BlacklistRepository,
  sessionRevocationKey,
} from '@/auth/domain/repositories/blacklist.repository';
import { LoginAttemptedEvent } from '@/auth/domain/events';
import {
  EVENT_PUBLISHER,
  type EventPublisher,
} from '@/core/events/event-publisher.port';
import { UnauthorizedError, ForbiddenError } from '@/core/errors/domain.error';
import {
  AUTH_TOKEN_TTL,
  type AuthTokenTtl,
} from '@/auth/domain/auth-token-ttl';

const DEFAULT_MAX_ACTIVE_SESSIONS = 5;

export interface LoginInput {
  email: string;
  password: string;
}

export interface LoginMetadata {
  deviceName?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

@Injectable()
export class LoginUseCase {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepository,
    @Inject(PASSWORD_HASHER)
    private readonly passwordHasher: PasswordHasher,
    @Inject(REFRESH_TOKEN_REPOSITORY)
    private readonly refreshTokenRepository: RefreshTokenRepository,
    @Inject(SESSION_REPOSITORY)
    private readonly sessionRepository: SessionRepository,
    @Inject(BLACKLIST_REPOSITORY)
    private readonly blacklistRepository: BlacklistRepository,
    private readonly tokenIssuer: TokenIssuerService,
    private readonly configService: ConfigService,
    @Inject(EVENT_PUBLISHER)
    private readonly eventPublisher: EventPublisher,
    @InjectPinoLogger(LoginUseCase.name)
    private readonly logger: PinoLogger,
    @Inject(AUTH_TOKEN_TTL)
    private readonly tokenTtl: AuthTokenTtl,
  ) {}

  private emitAuditEvent(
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

  async execute(
    input: LoginInput,
    metadata?: LoginMetadata,
  ): Promise<{
    accessToken: string;
    refreshToken: string;
    accessTokenExpiresAt: Date;
    refreshTokenExpiresAt: Date;
  }> {
    const user = await this.userRepository.findWithRolesAndPermissions({
      email: input.email,
    });

    // Always run a verification so response time does not reveal unknown emails
    const isPasswordValid = await this.passwordHasher.verify(
      user?.password,
      input.password,
    );

    if (!user || !isPasswordValid) {
      this.emitAuditEvent(
        'FAILED',
        user?.id.toString() ?? null,
        null,
        metadata,
      );
      throw new UnauthorizedError('Incorrect email or password');
    }

    if (!user.isActive) {
      this.emitAuditEvent('FAILED', user.id.toString(), null, metadata);
      throw new ForbiddenError('Inactive or pending user');
    }

    const maxActiveSessions =
      this.configService.get<number>('AUTH_MAX_ACTIVE_SESSIONS') ??
      DEFAULT_MAX_ACTIVE_SESSIONS;
    const activeSessions = await this.sessionRepository.findActiveByUserId(
      user.id.toString(),
    );

    if (activeSessions.length >= maxActiveSessions) {
      const evictedSessions = activeSessions.slice(
        Math.max(0, maxActiveSessions - 1),
      );
      const evictedIds = evictedSessions.map((session) =>
        session.id.toString(),
      );
      const blacklistExpiresAt = new Date(
        Date.now() + this.tokenTtl.accessTokenMs,
      );

      await this.blacklistRepository.revokeMany(
        evictedSessions.flatMap((session) => [
          { jti: session.currentJti, expiresAt: blacklistExpiresAt },
          {
            jti: sessionRevocationKey(session.id.toString()),
            expiresAt: blacklistExpiresAt,
          },
        ]),
      );
      await this.refreshTokenRepository.revokeBySessionIds(evictedIds);
      await this.sessionRepository.revokeMany(evictedIds);

      this.logger.info(
        {
          userId: user.id.toString(),
          evictedCount: evictedIds.length,
          maxActiveSessions,
        },
        'Evicted oldest active sessions due to AUTH_MAX_ACTIVE_SESSIONS limit',
      );
    }

    const jti = randomUUID();
    const session = await this.sessionRepository.create({
      userId: user.id.toString(),
      currentJti: jti,
      deviceName: metadata?.deviceName ?? null,
      ipAddress: metadata?.ipAddress ?? null,
      userAgent: metadata?.userAgent ?? null,
      expiresAt: new Date(Date.now() + this.tokenTtl.refreshTokenMs),
    });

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

    this.emitAuditEvent('SUCCESS', user.id.toString(), jti, metadata);

    return {
      accessToken,
      refreshToken,
      accessTokenExpiresAt,
      refreshTokenExpiresAt,
    };
  }
}
