import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '@/core/auth/decorators/roles.decorator';
import type { UserSession } from '@/core/auth/interfaces/user-session.interface';

/**
 * Opt-in guard: runs only where a route adds @UseGuards(RolesGuard). The global
 * PolicyGuard already enforces @Roles; pair this guard with the other one when a
 * route needs role AND permission. See docs/guides/en/authentication.md.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  private reflector: Reflector;

  constructor(reflector: Reflector) {
    this.reflector = reflector;
  }

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredRoles || requiredRoles.length === 0) {
      return true; // No roles required for this route
    }

    const { user } = context.switchToHttp().getRequest<{ user: UserSession }>();

    if (!user || !user.roles) {
      throw new ForbiddenException('User roles not found');
    }

    const hasRole = requiredRoles.some((role) => user.roles.includes(role));

    if (!hasRole) {
      throw new ForbiddenException(
        'Insufficient permissions to access this resource',
      );
    }

    return true;
  }
}
