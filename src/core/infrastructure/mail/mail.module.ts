import { type FactoryProvider, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MAILER, type Mailer } from '@/core/mail/mailer.port';
import { LogMailer } from '@/core/infrastructure/mail/log.mailer';
import { ResendMailer } from '@/core/infrastructure/mail/resend.mailer';

export const mailerProvider: FactoryProvider<Mailer> = {
  provide: MAILER,
  useFactory: (
    configService: ConfigService,
    logMailer: LogMailer,
    resendMailer: ResendMailer,
  ): Mailer =>
    configService.get<string>('MAIL_DRIVER') === 'resend'
      ? resendMailer
      : logMailer,
  inject: [ConfigService, LogMailer, ResendMailer],
};

@Module({
  providers: [LogMailer, ResendMailer, mailerProvider],
  exports: [MAILER],
})
export class MailModule {}
