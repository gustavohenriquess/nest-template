import { Inject, Injectable } from '@nestjs/common';
import {
  USER_AUTH_READER,
  type UserAuthReader,
} from '@/users/application/ports/user-auth-reader.port';
import { AccountEmailService } from '@/auth/application/services/account-email.service';

@Injectable()
export class ForgotPasswordUseCase {
  constructor(
    @Inject(USER_AUTH_READER)
    private readonly userReader: UserAuthReader,
    private readonly accountEmail: AccountEmailService,
  ) {}

  // Not awaited: the response takes the same time whether or not the e-mail
  // is registered
  async execute(email: string): Promise<void> {
    const user = await this.userReader.findForLogin(email);
    if (user) {
      void this.accountEmail.send('PASSWORD_RESET', {
        id: user.id.toString(),
        email: user.email,
      });
    }
  }
}
