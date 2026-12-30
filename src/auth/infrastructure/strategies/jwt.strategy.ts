import { Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { UserSession } from '@/core/auth/interfaces/user-session.interface';
import { getByPath } from '@/core/utils/get-by-path.helper';
import { RequestContext } from '@/core/infrastructure/context/request-context';
import {
  BLACKLIST_REPOSITORY,
  type BlacklistRepository,
} from '@/auth/domain/repositories';
import { extractAccessToken } from './access-token.extractor';

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value !== '';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  private configService: ConfigService;

  constructor(
    configService: ConfigService,
    @Inject(BLACKLIST_REPOSITORY)
    private readonly blacklistRepository: BlacklistRepository,
  ) {
    super({
      jwtFromRequest: extractAccessToken,
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('JWT_SECRET'),
    });
    this.configService = configService;
  }

  // This method is called after the JWT signature is successfully verified.
  async validate(payload: Record<string, any>): Promise<UserSession> {
    // Without jti and sid the token could not be revoked by logout or
    // logout-all
    if (
      !payload.sub ||
      !isNonEmptyString(payload.jti) ||
      !isNonEmptyString(payload.sid)
    ) {
      throw new UnauthorizedException('Invalid token payload');
    }

    const isRevoked = await this.blacklistRepository.isRevoked(
      payload.jti,
      payload.sid,
    );
    if (isRevoked) {
      throw new UnauthorizedException('Token has been revoked');
    }

    const rolesPath = this.configService.get<string>('AUTH_ROLES_CLAIM_PATH')!;
    const permissionsPath = this.configService.get<string>(
      'AUTH_PERMISSIONS_CLAIM_PATH',
    )!;

    const roles = getByPath(payload, rolesPath, []) as string[];
    const permissions = getByPath(payload, permissionsPath, []) as string[];

    const user: UserSession = {
      sub: payload.sub as string,
      email: payload.email as string,
      roles: Array.isArray(roles) ? roles : [roles].filter(Boolean),
      permissions: Array.isArray(permissions)
        ? permissions
        : [permissions].filter(Boolean),
      jti: payload.jti,
      sid: payload.sid,
      exp: typeof payload.exp === 'number' ? payload.exp : undefined,
    };

    // Populate the request-wide context
    RequestContext.user = user;

    return user;
  }
}
