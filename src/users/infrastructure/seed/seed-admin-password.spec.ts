import { createHash } from 'node:crypto';
import { assertSeedAdminPassword } from './seed-admin-password';

const OFF = { PASSWORD_BREACH_CHECK_ENABLED: 'false' };

describe('assertSeedAdminPassword', () => {
  let warn: ReturnType<typeof vi.fn<(message: string) => void>>;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    warn = vi.fn();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should accept the default admin123 with the breach check off', async () => {
    await expect(
      assertSeedAdminPassword('admin123', OFF, warn),
    ).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['too short', 'short', {}, 'Password must be at least 8 characters'],
    [
      'shorter than PASSWORD_MIN_LENGTH',
      'admin123',
      { PASSWORD_MIN_LENGTH: '12' },
      'Password must be at least 12 characters',
    ],
    [
      'equal to the admin email',
      'ADMIN@admin.com',
      {},
      'Password must not match your email or name',
    ],
    [
      'equal to the admin name',
      'administrator',
      {},
      'Password must not match your email or name',
    ],
  ])(
    'should fail with a clear message for a password %s',
    async (_l, password, env, reason) => {
      await expect(
        assertSeedAdminPassword(password, { ...OFF, ...env }, warn),
      ).rejects.toThrow(
        `Refusing to seed admin@admin.com: ${reason}. Set SEED_ADMIN_PASSWORD to a password that passes the password policy`,
      );
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('should refuse a breached password when the breach check is on (the default)', async () => {
    const sha1 = createHash('sha1').update('admin123').digest('hex');
    fetchMock.mockResolvedValue(
      new Response(`${sha1.slice(5).toUpperCase()}:99\r\n`),
    );

    await expect(assertSeedAdminPassword('admin123', {}, warn)).rejects.toThrow(
      'Refusing to seed admin@admin.com: This password has appeared in a data breach; choose a different one.',
    );
    expect(fetchMock).toHaveBeenCalledWith(
      `https://api.pwnedpasswords.com/range/${sha1.slice(0, 5).toUpperCase()}`,
      expect.anything(),
    );
  });

  it('should warn and go on when HIBP is down and the check fails open', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));

    await expect(
      assertSeedAdminPassword('a good seed password', {}, warn),
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(
      'Password breach check unavailable; password accepted',
    );
  });

  it('should fail when HIBP is down and the check fails closed', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));

    await expect(
      assertSeedAdminPassword(
        'a good seed password',
        { PASSWORD_BREACH_CHECK_FAIL_OPEN: 'false' },
        warn,
      ),
    ).rejects.toThrow(
      'Refusing to seed admin@admin.com: Password breach check unavailable; try again later.',
    );
  });

  it('should fail on an invalid PASSWORD_* variable before checking anything', async () => {
    await expect(
      assertSeedAdminPassword(
        'admin123',
        { ...OFF, PASSWORD_MIN_LENGTH: 'abc' },
        warn,
      ),
    ).rejects.toThrow(/PASSWORD_MIN_LENGTH|expected number/);
  });
});
