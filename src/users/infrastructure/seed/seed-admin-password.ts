import type { ConfigService } from '@nestjs/config';
import type { PinoLogger } from 'nestjs-pino';
import { passwordPolicyEnvSchema } from '@/core/config/env.schema';
import type { DomainError } from '@/core/errors/domain.error';
import { PasswordPolicy } from '@/users/application/services/password-policy';
import { HibpBreachedPasswordChecker } from '@/users/infrastructure/hibp/hibp-breached-password-checker';
import {
  DEFAULT_ADMIN_EMAIL,
  DEFAULT_ADMIN_NAME,
} from '@/users/domain/default-admin';

/**
 * The seed runs outside Nest, so it builds the same PasswordPolicy by hand
 * from the PASSWORD_* variables (same defaults as the app) and refuses to
 * seed the admin with a password the API would refuse.
 */
export async function assertSeedAdminPassword(
  password: string,
  env: NodeJS.ProcessEnv,
  warn: (message: string) => void,
): Promise<void> {
  const config: Record<string, unknown> = passwordPolicyEnvSchema.parse(env);
  const configService = {
    get: (key: string) => config[key],
    getOrThrow: (key: string) => config[key],
  } as unknown as ConfigService;
  const logger = {
    warn: (_details: unknown, message: string) => warn(message),
  } as unknown as PinoLogger;
  const policy = new PasswordPolicy(
    configService,
    new HibpBreachedPasswordChecker(configService),
    logger,
  );

  try {
    await policy.assertAcceptable(password, {
      email: DEFAULT_ADMIN_EMAIL,
      name: DEFAULT_ADMIN_NAME,
    });
  } catch (error) {
    // Only DomainErrors come out of the policy (the HIBP failure is one too)
    throw new Error(
      `Refusing to seed ${DEFAULT_ADMIN_EMAIL}: ${(error as DomainError).message}. Set SEED_ADMIN_PASSWORD to a password that passes the password policy`,
      { cause: error },
    );
  }
}
