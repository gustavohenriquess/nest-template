import type { PasswordHasher } from '@/users/domain/password-hasher';
import type { UserRepository } from '@/users/domain/repositories/user.repository';
import { UserPasswordRehasherService } from './user-password-rehasher.service';

describe('UserPasswordRehasherService', () => {
  const hash = vi.fn<PasswordHasher['hash']>();
  const needsRehash = vi.fn<PasswordHasher['needsRehash']>();
  const replacePasswordHash = vi.fn<UserRepository['replacePasswordHash']>();
  let rehasher: UserPasswordRehasherService;

  beforeEach(() => {
    vi.resetAllMocks();
    hash.mockResolvedValue('new-hash');
    replacePasswordHash.mockResolvedValue(true);
    rehasher = new UserPasswordRehasherService(
      { replacePasswordHash } as unknown as UserRepository,
      { hash, verify: vi.fn(), needsRehash, runInQueue: vi.fn() },
    );
  });

  it('should store a new hash only in place of the verified one', async () => {
    needsRehash.mockReturnValue(true);

    await rehasher.rehashIfNeeded('user-1', 'old-hash', 'password123');

    expect(needsRehash).toHaveBeenCalledWith('old-hash');
    expect(hash).toHaveBeenCalledWith('password123');
    expect(replacePasswordHash).toHaveBeenCalledWith(
      'user-1',
      'old-hash',
      'new-hash',
    );
  });

  it('should do nothing when the hash has the current parameters', async () => {
    needsRehash.mockReturnValue(false);

    await rehasher.rehashIfNeeded('user-1', 'hash', 'password123');

    expect(hash).not.toHaveBeenCalled();
    expect(replacePasswordHash).not.toHaveBeenCalled();
  });
});
