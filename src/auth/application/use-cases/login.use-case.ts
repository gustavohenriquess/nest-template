import { randomUUID } from 'node:crypto';
import { Injectable, Inject } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import * as argon2 from 'argon2';
import { issueAuthTokens } from '@/auth/application/helpers/issue-auth-tokens.helper';
import { LoginDto } from '@/auth/interface/dto/login.dto';
import { UserStatus } from '@/users/domain/user.entity';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '@/users/domain/user.repository';
import {
  REFRESH_TOKEN_REPOSITORY,
  type RefreshTokenRepository,
  SESSION_REPOSITORY,
  type SessionRepository,
} from '@/auth/domain/repositories';
import {
  BLACKLIST_REPOSITORY,
  type BlacklistRepository,
} from '@/core/auth/interfaces/blacklist.repository';
import { USER_LOGGED_IN_EVENT, UserLoggedInEvent } from '@/auth/domain/events';
import { UnauthorizedError, ForbiddenError } from '@/core/errors/domain.error';

// Hash of a discarded random value, using the same argon2 parameters as real ones
const DUMMY_PASSWORD_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$xQmwinnDRrqTWZNN3HbjSA$reddtWgByLTJ2x6AltWpwYNBxzOGifY03TnCPB2KvLg';
const DEFAULT_MAX_ACTIVE_SESSIONS = 5;
const ACCESS_TOKEN_BLACKLIST_TTL_MS = 15 * 60 * 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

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
    @Inject(REFRESH_TOKEN_REPOSITORY)
    private readonly refreshTokenRepository: RefreshTokenRepository,
    @Inject(SESSION_REPOSITORY)
    private readonly sessionRepository: SessionRepository,
    @Inject(BLACKLIST_REPOSITORY)
    private readonly blacklistRepository: BlacklistRepository,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly eventEmitter: EventEmitter2,
    @InjectPinoLogger(LoginUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  private emitAuditEvent(
    status: 'SUCCESS' | 'FAILED',
    userId: string | null,
    jti: string | null,
    metadata?: LoginMetadata,
  ): void {
    this.eventEmitter.emit(
      USER_LOGGED_IN_EVENT,
      new UserLoggedInEvent({
        userId,
        ipAddress: metadata?.ipAddress ?? null,
        userAgent: metadata?.userAgent ?? null,
        status,
        jti,
      }),
    );
  }

  async execute(
    dto: LoginDto,
    metadata?: LoginMetadata,
  ): Promise<{
    accessToken: string;
    refreshToken: string;
    accessTokenExpiresAt: Date;
    refreshTokenExpiresAt: Date;
  }> {
    const user = await this.userRepository.findWithRolesAndPermissions({
      email: dto.email,
    });

    // Always run a verification so response time does not reveal unknown emails
    const isPasswordValid = await argon2.verify(
      user?.password || DUMMY_PASSWORD_HASH,
      dto.password,
    );

    if (!user?.password || !isPasswordValid) {
      this.emitAuditEvent('FAILED', user?.id ?? null, null, metadata);
      this.logger.error(
        { userId: user?.id ?? null },
        'Incorrect email or password',
      );
      throw new UnauthorizedError('Incorrect email or password');
    }

    if (user.status !== UserStatus.ACTIVE) {
      this.emitAuditEvent('FAILED', user.id, null, metadata);
      this.logger.error(
        { userId: user.id, status: user.status },
        'Inactive or pending user',
      );
      throw new ForbiddenError('Inactive or pending user');
    }

    const maxActiveSessions =
      this.configService.get<number>('AUTH_MAX_ACTIVE_SESSIONS') ??
      DEFAULT_MAX_ACTIVE_SESSIONS;
    const activeSessions = await this.sessionRepository.findActiveByUserId(
      user.id,
    );

    if (activeSessions.length >= maxActiveSessions) {
      const evictedSessions = activeSessions.slice(
        Math.max(0, maxActiveSessions - 1),
      );
      const evictedIds = evictedSessions.map((session) =>
        session.id.toString(),
      );
      const blacklistExpiresAt = new Date(
        Date.now() + ACCESS_TOKEN_BLACKLIST_TTL_MS,
      );

      await this.blacklistRepository.revokeMany(
        evictedSessions.map((session) => ({
          jti: session.currentJti,
          expiresAt: blacklistExpiresAt,
        })),
      );
      await this.refreshTokenRepository.revokeBySessionIds(evictedIds);
      await this.sessionRepository.revokeMany(evictedIds);

      this.logger.info(
        {
          userId: user.id,
          evictedCount: evictedIds.length,
          maxActiveSessions,
        },
        'Evicted oldest active sessions due to AUTH_MAX_ACTIVE_SESSIONS limit',
      );
    }

    const jti = randomUUID();
    const session = await this.sessionRepository.create({
      userId: user.id,
      currentJti: jti,
      deviceName: metadata?.deviceName ?? null,
      ipAddress: metadata?.ipAddress ?? null,
      userAgent: metadata?.userAgent ?? null,
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    });

    const {
      accessToken,
      refreshToken,
      accessTokenExpiresAt,
      refreshTokenExpiresAt,
    } = await issueAuthTokens({
      user,
      sessionId: session.id.toString(),
      jti,
      jwtService: this.jwtService,
      configService: this.configService,
      refreshTokenRepository: this.refreshTokenRepository,
    });

    this.emitAuditEvent('SUCCESS', user.id, jti, metadata);

    return {
      accessToken,
      refreshToken,
      accessTokenExpiresAt,
      refreshTokenExpiresAt,
    };
  }
}
