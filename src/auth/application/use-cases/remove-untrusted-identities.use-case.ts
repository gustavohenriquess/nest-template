import { Inject, Injectable } from '@nestjs/common';
import { LogoutAllUseCase } from '@/auth/application/use-cases/logout-all.use-case';
import {
  EXTERNAL_IDENTITY_REPOSITORY,
  type ExternalIdentityRepository,
} from '@/auth/domain/repositories';
import { vouchesForEmail } from '@/auth/domain/oidc';

/**
 * Run when the account gets a password set by someone else than the user (an
 * admin, the password reset): the account becomes joinable by e-mail, so an
 * identity that never proved the e-mail (Entra ID, a Google address outside
 * Gmail) may be an attacker's and is unlinked. Sessions do not record the
 * login method, so every session ends, theirs included.
 */
@Injectable()
export class RemoveUntrustedIdentitiesUseCase {
  constructor(
    @Inject(EXTERNAL_IDENTITY_REPOSITORY)
    private readonly identities: ExternalIdentityRepository,
    private readonly logoutAllUseCase: LogoutAllUseCase,
  ) {}

  async execute(userId: string): Promise<void> {
    const untrusted = (await this.identities.findByUser(userId))
      .filter(({ provider, email }) => !vouchesForEmail(provider, email))
      .map(({ provider }) => provider);
    if (untrusted.length > 0) {
      await this.identities.remove(userId, untrusted);
    }
    await this.logoutAllUseCase.execute({ userId });
  }
}
