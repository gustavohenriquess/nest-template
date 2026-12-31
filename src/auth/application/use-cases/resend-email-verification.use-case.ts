import { Inject, Injectable } from '@nestjs/common';
import {
  USER_AUTH_READER,
  type UserAuthReader,
} from '@/users/application/ports/user-auth-reader.port';
import { AccountEmailService } from '@/auth/application/services/account-email.service';

@Injectable()
export class ResendEmailVerificationUseCase {
  constructor(
    @Inject(USER_AUTH_READER)
    private readonly userReader: UserAuthReader,
    private readonly accountEmail: AccountEmailService,
  ) {}

  // Not awaited, as in ForgotPasswordUseCase
  async execute(email: string): Promise<void> {
    const user = await this.userReader.findForLogin(email);
    if (user && !user.emailVerifiedAt) {
      void this.accountEmail.send('EMAIL_VERIFICATION', {
        id: user.id.toString(),
        email: user.email,
      });
    }
  }
}
