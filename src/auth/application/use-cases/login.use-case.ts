import { randomUUID } from 'node:crypto';
import { Injectable, Inject } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import * as argon2 from 'argon2';
import { generateOpaqueToken } from '@/core/utils/opaque-token.helper';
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

const ACCESS_TOKEN_TTL_FALLBACK_MS = 15 * 60 * 1000;
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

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
    const user = await this.userRepository.findByEmailWithRolesAndPermissions(
      dto.email,
    );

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

    const rolesPath =
      this.configService.get<string>('AUTH_ROLES_CLAIM_PATH') || 'roles';
    const permissionsPath =
      this.configService.get<string>('AUTH_PERMISSIONS_CLAIM_PATH') ||
      'permissions';

    const roleNames = user.roles ? user.roles.map((r) => r.name) : [];

    const rolePermissions = user.roles
      ? user.roles.flatMap((r) => r.permissions?.map((p) => p.name) || [])
      : [];

    const directPermissions = user.permissions
      ? user.permissions.map((p) => p.name)
      : [];

    const allPermissions = Array.from(
      new Set([...rolePermissions, ...directPermissions]),
    );

    const jti = randomUUID();
    const payload = {
      sub: user.id,
      email: user.email,
      jti,
      [rolesPath]: roleNames,
      [permissionsPath]: allPermissions,
    };

    const accessToken = this.jwtService.sign(payload);
    const decoded = this.jwtService.decode<{ exp?: number } | null>(
      accessToken,
    );
    const accessTokenExpiresAt = decoded?.exp
      ? new Date(decoded.exp * 1000)
      : new Date(Date.now() + ACCESS_TOKEN_TTL_FALLBACK_MS);

    const refreshTokenExpiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
    const { rawToken: refreshToken, tokenHash: refreshTokenHash } =
      generateOpaqueToken();
    await this.refreshTokenRepository.create(
      refreshTokenHash,
      user.id,
      jti,
      refreshTokenExpiresAt,
    );

    this.emitAuditEvent('SUCCESS', user.id, jti, metadata);

    return {
      accessToken,
      refreshToken,
      accessTokenExpiresAt,
      refreshTokenExpiresAt,
    };
  }
}
