import { type LogMailer } from './log.mailer';
import { mailerProvider } from './mail.module';
import { type ResendMailer } from './resend.mailer';

describe('mailerProvider', () => {
  const logMailer = { send: vi.fn() } as unknown as LogMailer;
  const resendMailer = { send: vi.fn() } as unknown as ResendMailer;
  const pick = (driver: string | undefined) =>
    mailerProvider.useFactory({ get: () => driver }, logMailer, resendMailer);

  it('should pick the Resend mailer for MAIL_DRIVER=resend', () => {
    expect(pick('resend')).toBe(resendMailer);
  });

  it.each(['log', undefined])('should pick the log mailer for %p', (driver) => {
    expect(pick(driver)).toBe(logMailer);
  });
});
