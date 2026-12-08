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
} from '@/auth/domain/repositories';
import { USER_LOGGED_IN_EVENT, UserLoggedInEvent } from '@/auth/domain/events';
import { UnauthorizedError, ForbiddenError } from '@/core/errors/domain.error';

export interface LoginMetadata {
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

    if (!user) {
      this.emitAuditEvent('FAILED', null, null, metadata);
      throw new UnauthorizedError('Incorrect email or password', this.logger);
    }

    const isPasswordValid = await argon2.verify(user.password!, dto.password);

    if (!isPasswordValid) {
      this.emitAuditEvent('FAILED', user.id, null, metadata);
      throw new UnauthorizedError('Incorrect email or password', this.logger);
    }

    if (user.status !== UserStatus.ACTIVE) {
      this.emitAuditEvent('FAILED', user.id, null, metadata);
      throw new ForbiddenError('Inactive or pending user', this.logger);
    }

    const {
      jti,
      accessToken,
      refreshToken,
      accessTokenExpiresAt,
      refreshTokenExpiresAt,
    } = await issueAuthTokens({
      user,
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
