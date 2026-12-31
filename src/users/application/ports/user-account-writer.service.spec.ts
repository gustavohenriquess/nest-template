import { UserAccountWriterService } from './user-account-writer.service';

describe('UserAccountWriterService', () => {
  const calls: string[] = [];
  const repository = {
    markEmailVerified: vi.fn((id: string) => {
      calls.push(`verify:${id}`);
      return Promise.resolve();
    }),
  };
  const updateUser = {
    execute: vi.fn((id: string) => {
      calls.push(`update:${id}`);
      return Promise.resolve();
    }),
  };
  const writer = new UserAccountWriterService(
    repository as never,
    updateUser as never,
  );

  beforeEach(() => {
    calls.length = 0;
    vi.clearAllMocks();
  });

  it('should change the password through UpdateUserUseCase, then verify the e-mail', async () => {
    await writer.resetPassword('user-1', 'NewPass123!');
    expect(updateUser.execute).toHaveBeenCalledWith('user-1', {
      password: 'NewPass123!',
    });
    expect(calls).toEqual(['update:user-1', 'verify:user-1']);
  });

  it('should verify the e-mail', async () => {
    await writer.markEmailVerified('user-1');
    expect(repository.markEmailVerified).toHaveBeenCalledWith('user-1');
  });
});
