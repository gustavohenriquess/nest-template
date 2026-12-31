import { BusinessRuleError } from '@/core/errors/domain.error';
import { hashOpaqueToken } from '@/core/utils/opaque-token.helper';
import { ResetPasswordUseCase } from './reset-password.use-case';
import { VerifyEmailUseCase } from './verify-email.use-case';

const TOKEN = 'a'.repeat(64);

describe('account token use cases', () => {
  let repository: { consume: ReturnType<typeof vi.fn> };
  let writer: {
    resetPassword: ReturnType<typeof vi.fn>;
    markEmailVerified: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    repository = { consume: vi.fn() };
    writer = {
      resetPassword: vi.fn().mockResolvedValue(undefined),
      markEmailVerified: vi.fn().mockResolvedValue(undefined),
    };
  });

  describe('ResetPasswordUseCase', () => {
    const run = () =>
      new ResetPasswordUseCase(repository as never, writer as never).execute(
        TOKEN,
        'NewPass123!',
      );

    it('should consume the token by its hash and reset the password', async () => {
      repository.consume.mockResolvedValue('user-1');
      await run();
      expect(repository.consume).toHaveBeenCalledWith(
        hashOpaqueToken(TOKEN),
        'PASSWORD_RESET',
      );
      expect(writer.resetPassword).toHaveBeenCalledWith(
        'user-1',
        'NewPass123!',
      );
    });

    it('should refuse an invalid, expired or used token', async () => {
      repository.consume.mockResolvedValue(null);
      await expect(run()).rejects.toThrow(
        new BusinessRuleError('Invalid or expired token'),
      );
      expect(writer.resetPassword).not.toHaveBeenCalled();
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
