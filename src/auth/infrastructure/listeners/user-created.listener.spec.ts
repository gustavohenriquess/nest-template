import { UserCreatedEvent } from '@/users/domain/events/user-created.event';
import { UserCreatedListener } from './user-created.listener';

describe('UserCreatedListener', () => {
  it('should send the verification e-mail to the new user', async () => {
    const accountEmail = { send: vi.fn().mockResolvedValue(undefined) };
    await new UserCreatedListener(accountEmail as never).handle(
      new UserCreatedEvent('user-1', 'john@example.com'),
    );
    expect(accountEmail.send).toHaveBeenCalledWith('EMAIL_VERIFICATION', {
      id: 'user-1',
      email: 'john@example.com',
    });
  });
});
