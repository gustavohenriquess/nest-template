import {
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { IS_PUBLIC_KEY } from '@/core/auth/decorators/public.decorator';
import { UserSession } from '@/core/auth/interfaces/user-session.interface';
import { getVerifiedAccessToken } from '@/auth/infrastructure/strategies/verified-access-token';

/* istanbul ignore next */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  private reflector: Reflector;

  constructor(reflector: Reflector) {
    super();
    this.reflector = reflector;
  }

  canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true; // Bypass Passport authentication
    }

    // The throttler already ran JwtStrategy.validate for this request: reuse
    // the outcome instead of querying the blacklist again
    const request = context.switchToHttp().getRequest<{ user?: UserSession }>();
    const verified = getVerifiedAccessToken(request);
    if (verified) {
      if ('rejection' in verified) {
        throw verified.rejection;
      }
      request.user = verified.session;
      return true;
    }

    return super.canActivate(context);
  }

  handleRequest<TUser = UserSession>(
    err: any,
    user: any,
    _info: any,
    _context: ExecutionContext,
    _status?: any,
  ): TUser {
    if (err || !user) {
      throw (
        err ||
        new UnauthorizedException('Authentication token is missing or invalid')
      );
    }
    return user as TUser;
  }
}
