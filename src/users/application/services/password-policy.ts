import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import {
  BusinessRuleError,
  ServiceUnavailableError,
} from '@/core/errors/domain.error';
import {
  BREACHED_PASSWORD_CHECKER,
  type BreachedPasswordChecker,
} from '@/users/domain/breached-password-checker';

export interface PasswordContext {
  email: string;
  name: string;
}

/**
 * The one check for every place that sets a password (create, update, reset).
 * NIST SP 800-63B: length only, no composition rules, not the user's own
 * email or name, not a breached password.
 */
@Injectable()
export class PasswordPolicy {
  constructor(
    private readonly configService: ConfigService,
    @Inject(BREACHED_PASSWORD_CHECKER)
    private readonly breachedPasswordChecker: BreachedPasswordChecker,
    @InjectPinoLogger(PasswordPolicy.name)
    private readonly logger: PinoLogger,
  ) {}

  async assertAcceptable(
    password: string,
    { email, name }: PasswordContext,
  ): Promise<void> {
    // Code points: an emoji counts as one character
    const length = [...password].length;
    const min = this.configService.getOrThrow<number>('PASSWORD_MIN_LENGTH');
    const max = this.configService.getOrThrow<number>('PASSWORD_MAX_LENGTH');
    if (length < min) {
      throw new BusinessRuleError(
        `Password must be at least ${min} characters`,
      );
    }
    if (length > max) {
      throw new BusinessRuleError(`Password must be at most ${max} characters`);
    }

    const normalized = password.trim().toLowerCase();
    const lowerEmail = email.trim().toLowerCase();
    const forbidden = [
      lowerEmail,
      lowerEmail.split('@')[0],
      name.trim().toLowerCase(),
    ];
    if (forbidden.includes(normalized)) {
      throw new BusinessRuleError('Password must not match your email or name');
    }

    if (!this.configService.get<boolean>('PASSWORD_BREACH_CHECK_ENABLED')) {
      return;
    }
    let breached: boolean;
    try {
      breached = await this.breachedPasswordChecker.isBreached(password);
    } catch (error) {
      if (!this.configService.get<boolean>('PASSWORD_BREACH_CHECK_FAIL_OPEN')) {
        throw new ServiceUnavailableError(
          'Password breach check unavailable; try again later',
        );
      }
      // The error never carries the password or its hash
      this.logger.warn(
        { err: (error as Error).message },
        'Password breach check unavailable; password accepted',
      );
      return;
    }
    if (breached) {
      throw new BusinessRuleError(
        'This password has appeared in a data breach; choose a different one',
      );
    }
  }
}
