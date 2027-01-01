import { type ConfigService } from '@nestjs/config';
import { type PinoLogger } from 'nestjs-pino';
import { AccountEmailService } from './account-email.service';
import { hashOpaqueToken } from '@/core/utils/opaque-token.helper';

const CONFIG: Record<string, string | number> = {
  AUTH_PASSWORD_RESET_URL: 'https://app.test/reset?lang=pt',
  AUTH_PASSWORD_RESET_TOKEN_TTL: 30 * 60 * 1000,
  AUTH_EMAIL_VERIFICATION_URL: 'https://app.test/verify',
  AUTH_EMAIL_VERIFICATION_TOKEN_TTL: 12 * 60 * 60 * 1000,
};

describe('AccountEmailService', () => {
  const user = { id: 'user-1', email: 'john@example.com' };
  let repository: { replace: ReturnType<typeof vi.fn> };
  let mailer: { send: ReturnType<typeof vi.fn> };
  let logger: {
    info: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
  };
  let service: AccountEmailService;

  beforeEach(() => {
    repository = { replace: vi.fn().mockResolvedValue(true) };
    mailer = { send: vi.fn().mockResolvedValue(undefined) };
    logger = { info: vi.fn(), error: vi.fn() };
    service = new AccountEmailService(
      repository as never,
      mailer as never,
      { getOrThrow: (key: string) => CONFIG[key] } as unknown as ConfigService,
      logger as unknown as PinoLogger,
    );
  });

  const sentToken = () => {
    const { text } = mailer.send.mock.calls[0][0] as { text: string };
    const url = new URL(text.split('\n').pop() as string);
    return { url, token: url.searchParams.get('token') as string };
  };

  it.each([
    [
      'PASSWORD_RESET',
      'Reset your password',
      'https://app.test/reset',
      30 * 60 * 1000,
    ],
    [
      'EMAIL_VERIFICATION',
      'Verify your e-mail',
      'https://app.test/verify',
      12 * 60 * 60 * 1000,
    ],
  ] as const)(
    'should store only the hash of a %s token and e-mail its link',
    async (type, subject, base, ttl) => {
      const before = Date.now();
      await service.send(type, user);

      const { url, token } = sentToken();
      expect(`${url.origin}${url.pathname}`).toBe(base);
      expect(token).toMatch(/^[0-9a-f]{64}$/);
      expect(mailer.send).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'john@example.com', subject }),
      );
      const stored = repository.replace.mock.calls[0][0] as {
        tokenHash: string;
        expiresAt: Date;
      };
      expect(repository.replace).toHaveBeenCalledWith({
        userId: 'user-1',
        email: 'john@example.com',
        type,
        tokenHash: hashOpaqueToken(token),
        expiresAt: expect.any(Date) as Date,
      });
      expect(stored.tokenHash).not.toBe(token);
      expect(stored.expiresAt.getTime()).toBeGreaterThanOrEqual(before + ttl);
      expect(logger.info).toHaveBeenCalledWith(
        { userId: 'user-1', type },
        'Account e-mail sent',
      );
    },
  );

  it('should keep the query string of the configured URL', async () => {
    await service.send('PASSWORD_RESET', user);
    expect(sentToken().url.searchParams.get('lang')).toBe('pt');
  });

  it('should log and not throw when the mailer fails', async () => {
    const error = new Error('down');
    mailer.send.mockRejectedValue(error);
    await expect(service.send('PASSWORD_RESET', user)).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith(
      { err: error, userId: 'user-1', type: 'PASSWORD_RESET' },
      'Failed to send account e-mail',
    );
  });

  it('should send nothing when the user changed e-mail or was deleted', async () => {
    repository.replace.mockResolvedValue(false);
    await service.send('PASSWORD_RESET', user);
    expect(mailer.send).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(
      { userId: 'user-1', type: 'PASSWORD_RESET' },
      'Account e-mail skipped: the user changed e-mail or was deleted',
    );
  });

  it('should not send the e-mail when the token cannot be stored', async () => {
    repository.replace.mockRejectedValue(new Error('db down'));
    await service.send('EMAIL_VERIFICATION', user);
    expect(mailer.send).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalled();
  });
});
