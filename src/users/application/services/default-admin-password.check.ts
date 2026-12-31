import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import {
  PASSWORD_HASHER,
  type PasswordHasher,
} from '@/users/domain/password-hasher';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '@/users/domain/repositories/user.repository';
import {
  DEFAULT_ADMIN_EMAIL,
  DEFAULT_ADMIN_PASSWORD,
  DEFAULT_ADMIN_ROLE,
} from '@/users/domain/default-admin';
import { runsProductionChecks } from '@/core/config/env.schema';
import { BOOT_NODE_ENV } from '@/core/config/boot-node-env';

/**
 * The seed creates admin@admin.com with admin123 whenever it runs without
 * NODE_ENV=production (a laptop, CI), and running it again never changes an
 * existing password. In production the app refuses to start while that
 * admin, or any active user with the ADMIN role (the seed admin renamed, for
 * one), still accepts the default password.
 */
@Injectable()
export class DefaultAdminPasswordCheck implements OnApplicationBootstrap {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepository,
    @Inject(PASSWORD_HASHER)
    private readonly passwordHasher: PasswordHasher,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    // The value before ConfigModule filled in its default: unset NODE_ENV
    // runs the production checks too
    if (!runsProductionChecks(BOOT_NODE_ENV)) {
      return;
    }
    const admins = await this.userRepository.findActiveByRoleOrEmail(
      DEFAULT_ADMIN_ROLE,
      DEFAULT_ADMIN_EMAIL,
    );
    for (const admin of admins) {
      if (
        await this.passwordHasher.verify(admin.password, DEFAULT_ADMIN_PASSWORD)
      ) {
        throw new Error(
          `Refusing to start in production: ${admin.email} still has the seed default password; change it or deactivate the user`,
        );
      }
    }
  }
}
