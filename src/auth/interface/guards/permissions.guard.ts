import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PERMISSIONS_KEY } from '@/core/auth/decorators/permissions.decorator';
import type { UserSession } from '@/core/auth/interfaces/user-session.interface';

/**
 * Opt-in guard: runs only where a route adds @UseGuards(PermissionsGuard). The global
 * PolicyGuard already enforces @Permissions; pair this guard with the other one when a
 * route needs role AND permission. See docs/guides/en/authentication.md.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredPermissions || requiredPermissions.length === 0) {
      return true;
    }

    const { user } = context.switchToHttp().getRequest<{ user: UserSession }>();

    if (!user || !user.permissions) {
      throw new ForbiddenException('User permissions not found');
    }

    const hasPermission = requiredPermissions.every((permission) =>
      user.permissions.includes(permission),
    );

    if (!hasPermission) {
      throw new ForbiddenException(
        'Insufficient permissions/scopes to access this resource',
      );
    }

    return true;
  }
}
