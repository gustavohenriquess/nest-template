import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { User, UserStatus } from '@/users/domain/entities/user.entity';
import { ForgotPasswordUseCase } from './forgot-password.use-case';
import { ResendEmailVerificationUseCase } from './resend-email-verification.use-case';

const user = (emailVerifiedAt: Date | null = null) =>
  User.create(
    {
      name: 'John',
      email: 'john@example.com',
      status: UserStatus.PENDING,
      emailVerifiedAt,
    },
    new UniqueEntityId('user-1'),
  );

describe('account e-mail requests', () => {
  let userReader: { findForLogin: ReturnType<typeof vi.fn> };
  let accountEmail: { send: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    userReader = { findForLogin: vi.fn() };
    accountEmail = { send: vi.fn().mockResolvedValue(undefined) };
  });

  describe('ForgotPasswordUseCase', () => {
    const run = (email: string) =>
      new ForgotPasswordUseCase(
        userReader as never,
        accountEmail as never,
      ).execute(email);

    it('should send a reset e-mail to a registered user', async () => {
      userReader.findForLogin.mockResolvedValue(user());
      await run('john@example.com');
      expect(userReader.findForLogin).toHaveBeenCalledWith('john@example.com');
      expect(accountEmail.send).toHaveBeenCalledWith('PASSWORD_RESET', {
        id: 'user-1',
        email: 'john@example.com',
      });
    });

    it('should send nothing for an unknown e-mail', async () => {
      userReader.findForLogin.mockResolvedValue(null);
      await expect(run('nobody@example.com')).resolves.toBeUndefined();
      expect(accountEmail.send).not.toHaveBeenCalled();
    });

    it('should not wait for the e-mail', async () => {
      userReader.findForLogin.mockResolvedValue(user());
      accountEmail.send.mockReturnValue(new Promise(() => undefined));
      await expect(run('john@example.com')).resolves.toBeUndefined();
    });
  });

  describe('ResendEmailVerificationUseCase', () => {
    const run = (email: string) =>
      new ResendEmailVerificationUseCase(
        userReader as never,
        accountEmail as never,
      ).execute(email);

    it('should send a verification e-mail to an unverified user', async () => {
      userReader.findForLogin.mockResolvedValue(user());
      await run('john@example.com');
      expect(accountEmail.send).toHaveBeenCalledWith('EMAIL_VERIFICATION', {
        id: 'user-1',
        email: 'john@example.com',
      });
    });

    it('should send nothing to a verified user or an unknown e-mail', async () => {
      userReader.findForLogin.mockResolvedValueOnce(user(new Date()));
      await run('john@example.com');
      userReader.findForLogin.mockResolvedValueOnce(null);
      await run('nobody@example.com');
      expect(accountEmail.send).not.toHaveBeenCalled();
    });
  });
});
