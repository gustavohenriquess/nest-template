import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import {
  Inject,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';
import { ConfigService } from '@nestjs/config';
import { UserSession } from '../interfaces/user-session.interface';
import { getByPath } from '../../utils/get-by-path.helper';
import { RequestContext } from '../../infrastructure/context/request-context';
import {
  BLACKLIST_REPOSITORY,
  type BlacklistRepository,
} from '../interfaces/blacklist.repository';

/* istanbul ignore next */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  private configService: ConfigService;

  constructor(
    configService: ConfigService,
    @Optional()
    @Inject(BLACKLIST_REPOSITORY)
    private readonly blacklistRepository?: BlacklistRepository,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        (request: Request) => {
          return (request?.cookies as Record<string, string>)?.accessToken;
        },
        ExtractJwt.fromAuthHeaderAsBearerToken(),
      ]),
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('JWT_SECRET'),
    });
    this.configService = configService;
  }

  // This method is called after the JWT signature is successfully verified.
  async validate(payload: Record<string, any>): Promise<UserSession> {
    if (!payload.sub) {
      throw new UnauthorizedException('Invalid token payload');
    }

    if (typeof payload.jti === 'string' && this.blacklistRepository) {
      const isRevoked = await this.blacklistRepository.isRevoked(payload.jti);
      if (isRevoked) {
        throw new UnauthorizedException('Token has been revoked');
      }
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
      jti: typeof payload.jti === 'string' ? payload.jti : undefined,
      sid: typeof payload.sid === 'string' ? payload.sid : undefined,
      exp: typeof payload.exp === 'number' ? payload.exp : undefined,
    };

    // Populamos o contexto global da requisição
    RequestContext.user = user;

    return user;
  }
}
