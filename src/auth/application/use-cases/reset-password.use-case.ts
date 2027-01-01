import { Inject, Injectable } from '@nestjs/common';
import {
  ACCOUNT_TOKEN_REPOSITORY,
  type AccountTokenRepository,
} from '@/auth/domain/repositories';
import {
  USER_ACCOUNT_WRITER,
  type UserAccountWriter,
} from '@/users/application/ports/user-account-writer.port';
import {
  LOGIN_LOCKOUT,
  type LoginLockout,
} from '@/auth/application/ports/login-lockout.port';
import { BusinessRuleError } from '@/core/errors/domain.error';
import { hashOpaqueToken } from '@/core/utils/opaque-token.helper';

@Injectable()
export class ResetPasswordUseCase {
  constructor(
    @Inject(ACCOUNT_TOKEN_REPOSITORY)
    private readonly accountTokenRepository: AccountTokenRepository,
    @Inject(USER_ACCOUNT_WRITER)
    private readonly userWriter: UserAccountWriter,
    @Inject(LOGIN_LOCKOUT)
    private readonly loginLockout: LoginLockout,
  ) {}

  async execute(token: string, password: string): Promise<void> {
    const tokenHash = hashOpaqueToken(token);
    const userId = await this.accountTokenRepository.findActive(
      tokenHash,
      'PASSWORD_RESET',
    );
    if (!userId) throw invalidToken();
    // The token is spent only after the policy and the hash (503 when the
    // argon2 queue is full) pass, so the same link can be tried again
    const passwordHash = await this.userWriter.hashNewPassword(
      userId,
      password,
    );
    if (
      !passwordHash ||
      (await this.accountTokenRepository.consume(
        tokenHash,
        'PASSWORD_RESET',
      )) !== userId
    ) {
      throw invalidToken();
    }
    await this.userWriter.resetPassword(userId, passwordHash);
    // Whoever holds the link proved the e-mail, so the account lockout ends
    await this.loginLockout.reset(userId);
  }
}

const invalidToken = (): BusinessRuleError =>
  new BusinessRuleError('Invalid or expired token');
