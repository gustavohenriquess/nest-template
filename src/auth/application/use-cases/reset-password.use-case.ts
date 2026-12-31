import { Inject, Injectable } from '@nestjs/common';
import {
  ACCOUNT_TOKEN_REPOSITORY,
  type AccountTokenRepository,
} from '@/auth/domain/repositories';
import {
  USER_ACCOUNT_WRITER,
  type UserAccountWriter,
} from '@/users/application/ports/user-account-writer.port';
import { BusinessRuleError } from '@/core/errors/domain.error';
import { hashOpaqueToken } from '@/core/utils/opaque-token.helper';

@Injectable()
export class ResetPasswordUseCase {
  constructor(
    @Inject(ACCOUNT_TOKEN_REPOSITORY)
    private readonly accountTokenRepository: AccountTokenRepository,
    @Inject(USER_ACCOUNT_WRITER)
    private readonly userWriter: UserAccountWriter,
  ) {}

  async execute(token: string, password: string): Promise<void> {
    const userId = await this.accountTokenRepository.consume(
      hashOpaqueToken(token),
      'PASSWORD_RESET',
    );
    if (!userId) {
      throw new BusinessRuleError('Invalid or expired token');
    }
    await this.userWriter.resetPassword(userId, password);
  }
}
