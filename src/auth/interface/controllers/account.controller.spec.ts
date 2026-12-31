import { Reflector } from '@nestjs/core';
import { AccountController } from './account.controller';

const ACCEPTED = {
  message: 'If the e-mail is registered, a message was sent to it',
};

describe('AccountController', () => {
  const forgot = { execute: vi.fn().mockResolvedValue(undefined) };
  const reset = { execute: vi.fn().mockResolvedValue(undefined) };
  const verify = { execute: vi.fn().mockResolvedValue(undefined) };
  const resend = { execute: vi.fn().mockResolvedValue(undefined) };
  const controller = new AccountController(
    forgot as never,
    reset as never,
    verify as never,
    resend as never,
  );

  it('should answer forgot-password with the same message', async () => {
    await expect(
      controller.forgotPassword({ email: 'john@example.com' }),
    ).resolves.toEqual(ACCEPTED);
    expect(forgot.execute).toHaveBeenCalledWith('john@example.com');
  });

  it('should reset the password with the token', async () => {
    await controller.resetPassword({ token: 't', password: 'NewPass123!' });
    expect(reset.execute).toHaveBeenCalledWith('t', 'NewPass123!');
  });

  it('should verify the e-mail with the token', async () => {
    await controller.verifyEmail({ token: 't' });
    expect(verify.execute).toHaveBeenCalledWith('t');
  });

  it('should answer the resend with the same message', async () => {
    await expect(
      controller.resendEmailVerification({ email: 'john@example.com' }),
    ).resolves.toEqual(ACCEPTED);
    expect(resend.execute).toHaveBeenCalledWith('john@example.com');
  });

  it.each([
    'forgotPassword',
    'resetPassword',
    'verifyEmail',
    'resendEmailVerification',
  ] as const)(
    'should limit %s to 5 requests per 15 minutes on both throttlers',
    (method) => {
      const reflector = new Reflector();
      // eslint-disable-next-line @typescript-eslint/unbound-method
      const handler = AccountController.prototype[method];
      for (const name of ['global', 'authenticated']) {
        expect(reflector.get(`THROTTLER:LIMIT${name}`, handler)).toBe(5);
        expect(reflector.get(`THROTTLER:TTL${name}`, handler)).toBe(900000);
      }
    },
  );
});
