import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import {
  ACCOUNT_TOKEN_REPOSITORY,
  type AccountTokenRepository,
  type AccountTokenType,
} from '@/auth/domain/repositories';
import { MAILER, type Mailer } from '@/core/mail/mailer.port';
import { generateOpaqueToken } from '@/core/utils/opaque-token.helper';

export interface AccountEmailRecipient {
  id: string;
  email: string;
}

const EMAILS: Record<
  AccountTokenType,
  { urlKey: string; ttlKey: string; subject: string; text: string }
> = {
  PASSWORD_RESET: {
    urlKey: 'AUTH_PASSWORD_RESET_URL',
    ttlKey: 'AUTH_PASSWORD_RESET_TOKEN_TTL',
    subject: 'Reset your password',
    text: 'Open this link to choose a new password:',
  },
  EMAIL_VERIFICATION: {
    urlKey: 'AUTH_EMAIL_VERIFICATION_URL',
    ttlKey: 'AUTH_EMAIL_VERIFICATION_TOKEN_TTL',
    subject: 'Verify your e-mail',
    text: 'Open this link to verify your e-mail:',
  },
};

/**
 * Issues a one-time token and e-mails its link. Never throws: a failure is
 * logged, so the caller's response does not reveal whether the user exists.
 */
@Injectable()
export class AccountEmailService {
  constructor(
    @Inject(ACCOUNT_TOKEN_REPOSITORY)
    private readonly accountTokenRepository: AccountTokenRepository,
    @Inject(MAILER)
    private readonly mailer: Mailer,
    private readonly configService: ConfigService,
    @InjectPinoLogger(AccountEmailService.name)
    private readonly logger: PinoLogger,
  ) {}

  async send(
    type: AccountTokenType,
    user: AccountEmailRecipient,
  ): Promise<void> {
    const email = EMAILS[type];
    try {
      const { rawToken, tokenHash } = generateOpaqueToken();
      const stored = await this.accountTokenRepository.replace({
        userId: user.id,
        email: user.email,
        type,
        tokenHash,
        expiresAt: new Date(
          Date.now() + this.configService.getOrThrow<number>(email.ttlKey),
        ),
      });
      if (!stored) {
        this.logger.info(
          { userId: user.id, type },
          'Account e-mail skipped: the user changed e-mail or was deleted',
        );
        return;
      }
      const link = new URL(this.configService.getOrThrow<string>(email.urlKey));
      link.searchParams.set('token', rawToken);
      await this.mailer.send({
        to: user.email,
        subject: email.subject,
        text: `${email.text}\n\n${link.toString()}`,
      });
      this.logger.info({ userId: user.id, type }, 'Account e-mail sent');
    } catch (error: unknown) {
      this.logger.error(
        { err: error, userId: user.id, type },
        'Failed to send account e-mail',
      );
    }
  }
}
