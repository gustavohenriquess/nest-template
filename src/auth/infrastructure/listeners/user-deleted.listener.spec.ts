import { UserDeletedListener } from './user-deleted.listener';
import type { LogoutAllUseCase } from '@/auth/application/use-cases/logout-all.use-case';

describe('UserDeletedListener', () => {
  it('should revoke every session of the deleted user', async () => {
    const logoutAllUseCase = {
      execute: jest.fn().mockResolvedValue(undefined),
    };
    const listener = new UserDeletedListener(
      logoutAllUseCase as unknown as LogoutAllUseCase,
    );

    await listener.handle({ userId: 'user-1' });

    expect(logoutAllUseCase.execute).toHaveBeenCalledWith({ userId: 'user-1' });
  });
});
