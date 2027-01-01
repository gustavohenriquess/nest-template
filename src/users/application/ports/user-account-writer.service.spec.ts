import { BusinessRuleError } from '@/core/errors/domain.error';
import { UserCredentialsChangedEvent } from '@/users/domain/events/user-credentials-changed.event';
import { UserAccountWriterService } from './user-account-writer.service';

describe('UserAccountWriterService', () => {
  const calls: string[] = [];
  const repository = {
    findById: vi.fn(),
    update: vi.fn((id: string) => {
      calls.push(`update:${id}`);
      return Promise.resolve();
    }),
    markEmailVerified: vi.fn((id: string) => {
      calls.push(`verify:${id}`);
      return Promise.resolve();
    }),
  };
  const hasher = { hash: vi.fn() };
  const publisher = {
    publish: vi.fn(() => {
      calls.push('publish');
      return Promise.resolve();
    }),
  };
  const policy = { assertAcceptable: vi.fn() };
  const writer = new UserAccountWriterService(
    repository as never,
    hasher as never,
    publisher,
    policy as never,
  );

  beforeEach(() => {
    calls.length = 0;
    vi.clearAllMocks();
  });

  describe('hashNewPassword', () => {
    it('should check the password with the user e-mail and name, then hash it', async () => {
      repository.findById.mockResolvedValue({
        email: 'jane@test.com',
        name: 'Jane',
      });
      policy.assertAcceptable.mockResolvedValue(undefined);
      hasher.hash.mockResolvedValue('new-hash');

      await expect(
        writer.hashNewPassword('user-1', 'NewPass123!'),
      ).resolves.toBe('new-hash');
      expect(repository.findById).toHaveBeenCalledWith('user-1');
      expect(policy.assertAcceptable).toHaveBeenCalledWith('NewPass123!', {
        email: 'jane@test.com',
        name: 'Jane',
      });
      expect(hasher.hash).toHaveBeenCalledWith('NewPass123!');
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('should not hash a password the policy refuses', async () => {
      repository.findById.mockResolvedValue({ email: 'j@t.com', name: 'J' });
      policy.assertAcceptable.mockRejectedValue(new BusinessRuleError('weak'));

      await expect(writer.hashNewPassword('user-1', 'j@t.com')).rejects.toThrow(
        BusinessRuleError,
      );
      expect(hasher.hash).not.toHaveBeenCalled();
    });

    it('should return null for a missing user', async () => {
      repository.findById.mockResolvedValue(null);
      await expect(writer.hashNewPassword('user-1', 'x')).resolves.toBeNull();
      expect(policy.assertAcceptable).not.toHaveBeenCalled();
    });
  });

  // passwordSet: auth also unlinks the identities that never proved the
  // e-mail, as when an admin sets the password
  it('should store the hash, end every session and unlink untrusted identities, then verify the e-mail', async () => {
    await writer.resetPassword('user-1', 'new-hash');
    expect(repository.update).toHaveBeenCalledWith('user-1', {
      password: 'new-hash',
    });
    expect(publisher.publish).toHaveBeenCalledWith(
      new UserCredentialsChangedEvent('user-1', true),
    );
    expect(calls).toEqual(['update:user-1', 'publish', 'verify:user-1']);
  });

  it('should verify the e-mail', async () => {
    await writer.markEmailVerified('user-1');
    expect(repository.markEmailVerified).toHaveBeenCalledWith('user-1');
  });
});
