import { randomInt, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { Injectable, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TokenIssuerService } from '@/auth/application/services/token-issuer.service';
import {
  PASSWORD_HASHER,
  type PasswordHasher,
} from '@/users/domain/password-hasher';
import {
  USER_AUTH_READER,
  type UserAuthReader,
} from '@/users/application/ports/user-auth-reader.port';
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
import { UnauthorizedError, ForbiddenError } from '@/core/errors/domain.error';
import {
  LOGIN_LOCKOUT,
  type LoginLockout,
} from '@/auth/application/ports/login-lockout.port';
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
    @Inject(USER_AUTH_READER)
    private readonly userReader: UserAuthReader,
    @Inject(PASSWORD_HASHER)
    private readonly passwordHasher: PasswordHasher,
    @Inject(SESSION_REPOSITORY)
    private readonly sessionRepository: SessionRepository,
    private readonly tokenIssuer: TokenIssuerService,
    private readonly configService: ConfigService,
    @Inject(EVENT_PUBLISHER)
    private readonly eventPublisher: EventPublisher,
    @InjectPinoLogger(LoginUseCase.name)
    private readonly logger: PinoLogger,
    @Inject(AUTH_TOKEN_TTL)
    private readonly tokenTtl: AuthTokenTtl,
    @Inject(LOGIN_LOCKOUT)
    private readonly loginLockout: LoginLockout,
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

  // AUTH_LOGIN_REJECT_DELAY_MS plus up to 10% more, as argon2 times vary
  private async rejectAfterDelay(): Promise<never> {
    const delayMs = this.configService.getOrThrow<number>(
      'AUTH_LOGIN_REJECT_DELAY_MS',
    );
    await sleep(delayMs + randomInt(Math.floor(delayMs / 10) + 1));
    throw new UnauthorizedError('Incorrect email or password');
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
    const user = await this.userReader.findForLogin(input.email);

    // Unknown e-mail or locked account: no argon2, the same 401 after a wait
    // about as long as a real check
    if (!user) {
      this.emitAuditEvent('FAILED', null, null, metadata);
      return this.rejectAfterDelay();
    }
    const userId = user.id.toString();
    if (await this.loginLockout.isLocked(userId)) {
      this.emitAuditEvent('LOCKED', userId, null, metadata);
      return this.rejectAfterDelay();
    }

    const isPasswordValid = await this.passwordHasher.verify(
      user.password,
      input.password,
    );

    if (!isPasswordValid) {
      const lockedUntil = await this.loginLockout.registerFailure(userId);
      if (lockedUntil) {
        this.logger.warn(
          { userId, lockedUntil },
          'Account locked after repeated login failures',
        );
      }
      this.emitAuditEvent('FAILED', userId, null, metadata);
      throw new UnauthorizedError('Incorrect email or password');
    }

    if (!user.isActive) {
      this.emitAuditEvent('FAILED', user.id.toString(), null, metadata);
      throw new ForbiddenError('Inactive or pending user');
    }

    const maxActiveSessions =
      this.configService.get<number>('AUTH_MAX_ACTIVE_SESSIONS') ??
      DEFAULT_MAX_ACTIVE_SESSIONS;
    const jti = randomUUID();
    const created = await this.sessionRepository.createWithinLimit(
      {
        userId: user.id.toString(),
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
        verifiedPasswordHash: user.password as string,
      },
    );
    // The password changed (or the user was deactivated) after the check
    if (!created) {
      this.emitAuditEvent('FAILED', user.id.toString(), null, metadata);
      throw new UnauthorizedError('Incorrect email or password');
    }
    const { session, evictedSessionIds } = created;

    if (evictedSessionIds.length > 0) {
      this.logger.info(
        {
          userId: user.id.toString(),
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

    await this.loginLockout.reset(userId);
    this.emitAuditEvent('SUCCESS', user.id.toString(), jti, metadata);

    return {
      accessToken,
      refreshToken,
      accessTokenExpiresAt,
      refreshTokenExpiresAt,
    };
  }
}
