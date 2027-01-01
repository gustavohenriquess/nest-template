import { type ConfigService } from '@nestjs/config';
import { type PinoLogger } from 'nestjs-pino';
import { LogMailer, maskEmail } from './log.mailer';

const message = {
  to: 'john@example.com',
  subject: 'Subject',
  text: 'link: http://x/?token=abc',
};

const createMailer = (nodeEnv: string) => {
  const logger = { info: vi.fn() };
  const config = {
    get: vi.fn((key: string) =>
      key === 'NODE_ENV' ? nodeEnv : 'no-reply@example.com',
    ),
  };
  const mailer = new LogMailer(
    config as unknown as ConfigService,
    logger as unknown as PinoLogger,
  );
  return { mailer, logger };
};

describe('LogMailer', () => {
  it('should log the masked recipient, the subject and the body outside production', async () => {
    const { mailer, logger } = createMailer('development');
    await mailer.send(message);
    expect(logger.info).toHaveBeenCalledWith(
      {
        from: 'no-reply@example.com',
        to: 'j***@example.com',
        subject: 'Subject',
        text: message.text,
      },
      'E-mail not sent (MAIL_DRIVER=log)',
    );
  });

  it('should omit the body in production', async () => {
    const { mailer, logger } = createMailer('production');
    await mailer.send(message);
    expect(logger.info).toHaveBeenCalledWith(
      {
        from: 'no-reply@example.com',
        to: 'j***@example.com',
        subject: 'Subject',
      },
      'E-mail not sent (MAIL_DRIVER=log)',
    );
  });
});

describe('maskEmail', () => {
  it.each([
    ['john@example.com', 'j***@example.com'],
    ['@example.com', '***'],
    ['no-at-sign', '***'],
  ])('should mask %p as %p', (email, masked) => {
    expect(maskEmail(email)).toBe(masked);
  });
});
