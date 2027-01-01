import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { Mailer, MailMessage } from '@/core/mail/mailer.port';

export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  return at < 1 ? '***' : `${email[0]}***${email.slice(at)}`;
}

/**
 * MAIL_DRIVER=log: nothing leaves the process. Outside production the body
 * (with the link) is logged so a developer can open it.
 */
@Injectable()
export class LogMailer implements Mailer {
  constructor(
    private readonly configService: ConfigService,
    @InjectPinoLogger(LogMailer.name)
    private readonly logger: PinoLogger,
  ) {}

  send(message: MailMessage): Promise<void> {
    const isProduction =
      this.configService.get<string>('NODE_ENV') === 'production';
    this.logger.info(
      {
        from: this.configService.get<string>('MAIL_FROM'),
        to: maskEmail(message.to),
        subject: message.subject,
        ...(!isProduction && { text: message.text }),
      },
      'E-mail not sent (MAIL_DRIVER=log)',
    );
    return Promise.resolve();
  }
}
