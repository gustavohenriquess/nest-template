import { Injectable, Inject } from '@nestjs/common';
import {
  SessionOpenerService,
  type LoginMetadata,
  type LoginTokens,
} from '@/auth/application/services/session-opener.service';
import {
  PASSWORD_HASHER,
  type PasswordHasher,
} from '@/users/domain/password-hasher';
import {
  USER_AUTH_READER,
  type UserAuthReader,
} from '@/users/application/ports/user-auth-reader.port';
import { UnauthorizedError, ForbiddenError } from '@/core/errors/domain.error';

export interface LoginInput {
  email: string;
  password: string;
}

@Injectable()
export class LoginUseCase {
  constructor(
    @Inject(USER_AUTH_READER)
    private readonly userReader: UserAuthReader,
    @Inject(PASSWORD_HASHER)
    private readonly passwordHasher: PasswordHasher,
    private readonly sessionOpener: SessionOpenerService,
  ) {}

  async execute(
    input: LoginInput,
    metadata?: LoginMetadata,
  ): Promise<LoginTokens> {
    const user = await this.userReader.findForLogin(input.email);

    // Always run a verification so response time does not reveal unknown emails
    const isPasswordValid = await this.passwordHasher.verify(
      user?.password,
      input.password,
    );

    if (!user || !isPasswordValid) {
      this.sessionOpener.audit(
        'FAILED',
        user?.id.toString() ?? null,
        null,
        metadata,
      );
      throw new UnauthorizedError('Incorrect email or password');
    }

    if (!user.isActive) {
      this.sessionOpener.audit('FAILED', user.id.toString(), null, metadata);
      throw new ForbiddenError('Inactive or pending user');
    }

    const tokens = await this.sessionOpener.open(user, metadata, user.password);
    // The password changed (or the user was deactivated) after the check
    if (!tokens) {
      this.sessionOpener.audit('FAILED', user.id.toString(), null, metadata);
      throw new UnauthorizedError('Incorrect email or password');
    }

    return tokens;
  }
}
