import {
  BusinessRuleError,
  ServiceUnavailableError,
} from '@/core/errors/domain.error';
import { hashOpaqueToken } from '@/core/utils/opaque-token.helper';
import { ResetPasswordUseCase } from './reset-password.use-case';
import { VerifyEmailUseCase } from './verify-email.use-case';

const TOKEN = 'a'.repeat(64);

describe('account token use cases', () => {
  let repository: {
    findActive: ReturnType<typeof vi.fn>;
    consume: ReturnType<typeof vi.fn>;
  };
  let writer: {
    hashNewPassword: ReturnType<typeof vi.fn>;
    resetPassword: ReturnType<typeof vi.fn>;
    markEmailVerified: ReturnType<typeof vi.fn>;
  };
  let lockout: { reset: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    repository = { findActive: vi.fn(), consume: vi.fn() };
    writer = {
      hashNewPassword: vi.fn().mockResolvedValue('new-hash'),
      resetPassword: vi.fn().mockResolvedValue(undefined),
      markEmailVerified: vi.fn().mockResolvedValue(undefined),
    };
    lockout = { reset: vi.fn().mockResolvedValue(undefined) };
  });

  describe('ResetPasswordUseCase', () => {
    const run = () =>
      new ResetPasswordUseCase(
        repository as never,
        writer as never,
        lockout as never,
      ).execute(TOKEN, 'NewPass123!');

    it('should check and hash the password, then consume the token and store the hash', async () => {
      repository.findActive.mockResolvedValue('user-1');
      repository.consume.mockResolvedValue('user-1');
      await run();
      expect(repository.findActive).toHaveBeenCalledWith(
        hashOpaqueToken(TOKEN),
        'PASSWORD_RESET',
      );
      expect(writer.hashNewPassword).toHaveBeenCalledWith(
        'user-1',
        'NewPass123!',
      );
      expect(repository.consume).toHaveBeenCalledWith(
        hashOpaqueToken(TOKEN),
        'PASSWORD_RESET',
      );
      const order = (fn: ReturnType<typeof vi.fn>) =>
        fn.mock.invocationCallOrder[0];
      expect(order(repository.findActive)).toBeLessThan(
        order(writer.hashNewPassword),
      );
      expect(order(writer.hashNewPassword)).toBeLessThan(
        order(repository.consume),
      );
      expect(writer.resetPassword).toHaveBeenCalledWith('user-1', 'new-hash');
      expect(lockout.reset).toHaveBeenCalledWith('user-1');
      expect(order(writer.resetPassword)).toBeLessThan(order(lockout.reset));
    });

    it('should refuse an invalid, expired or used token without checking the password', async () => {
      repository.findActive.mockResolvedValue(null);
      await expect(run()).rejects.toThrow(
        new BusinessRuleError('Invalid or expired token'),
      );
      expect(writer.hashNewPassword).not.toHaveBeenCalled();
      expect(repository.consume).not.toHaveBeenCalled();
      expect(lockout.reset).not.toHaveBeenCalled();
    });

    it.each([
      [
        'refused by the policy',
        new BusinessRuleError('Password must be at least 8 characters'),
      ],
      ['a full argon2 queue (503)', new ServiceUnavailableError('busy', 1)],
    ])(
      'should keep the token unused when the password fails: %s',
      async (_, error) => {
        repository.findActive.mockResolvedValue('user-1');
        writer.hashNewPassword.mockRejectedValue(error);
        await expect(run()).rejects.toBe(error);
        expect(repository.consume).not.toHaveBeenCalled();
        expect(writer.resetPassword).not.toHaveBeenCalled();
        expect(lockout.reset).not.toHaveBeenCalled();
      },
    );

    it('should refuse when the user is gone before the hash', async () => {
      repository.findActive.mockResolvedValue('user-1');
      writer.hashNewPassword.mockResolvedValue(null);
      await expect(run()).rejects.toThrow(BusinessRuleError);
      expect(repository.consume).not.toHaveBeenCalled();
    });

    it('should refuse when a concurrent reset spent the token first', async () => {
      repository.findActive.mockResolvedValue('user-1');
      repository.consume.mockResolvedValue(null);
      await expect(run()).rejects.toThrow(BusinessRuleError);
      expect(writer.resetPassword).not.toHaveBeenCalled();
      expect(lockout.reset).not.toHaveBeenCalled();
    });
  });

  describe('VerifyEmailUseCase', () => {
    const run = () =>
      new VerifyEmailUseCase(repository as never, writer as never).execute(
        TOKEN,
      );

    it('should consume the token by its hash and verify the e-mail', async () => {
      repository.consume.mockResolvedValue('user-1');
      await run();
      expect(repository.consume).toHaveBeenCalledWith(
        hashOpaqueToken(TOKEN),
        'EMAIL_VERIFICATION',
      );
      expect(writer.markEmailVerified).toHaveBeenCalledWith('user-1');
    });

    it('should refuse an invalid, expired or used token', async () => {
      repository.consume.mockResolvedValue(null);
      await expect(run()).rejects.toThrow(BusinessRuleError);
      expect(writer.markEmailVerified).not.toHaveBeenCalled();
    });
  });
});
