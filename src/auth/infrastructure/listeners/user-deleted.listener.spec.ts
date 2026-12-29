import { Test } from '@nestjs/testing';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { UserDeletedListener } from './user-deleted.listener';
import { LogoutAllUseCase } from '@/auth/application/use-cases/logout-all.use-case';
import { UserDeletedEvent } from '@/users/domain/events/user-deleted.event';
import { DeleteUserUseCase } from '@/users/application/use-cases/delete-user.use-case';
import { USER_REPOSITORY } from '@/users/domain/repositories/user.repository';
import { EventsModule } from '@/core/infrastructure/events/events.module';

describe('UserDeletedListener', () => {
  it('should revoke every session of the deleted user', async () => {
    const logoutAllUseCase = {
      execute: jest.fn().mockResolvedValue(undefined),
    };
    const listener = new UserDeletedListener(
      logoutAllUseCase as unknown as LogoutAllUseCase,
    );

    await listener.handle(new UserDeletedEvent('user-1'));

    expect(logoutAllUseCase.execute).toHaveBeenCalledWith({ userId: 'user-1' });
  });

  // Wires the real EventEmitter2 + @OnEvent: by default @OnEvent swallows
  // listener errors, so this proves the delete really aborts when the
  // revocation fails
  describe('with the real event bus', () => {
    const userRepository = {
      findById: jest.fn(),
      delete: jest.fn(),
    };
    const logoutAllUseCase = { execute: jest.fn() };
    let deleteUser: DeleteUserUseCase;

    beforeEach(async () => {
      jest.clearAllMocks();
      userRepository.findById.mockResolvedValue({ id: 'user-1' });
      const moduleRef = await Test.createTestingModule({
        imports: [EventEmitterModule.forRoot(), EventsModule],
        providers: [
          UserDeletedListener,
          DeleteUserUseCase,
          { provide: LogoutAllUseCase, useValue: logoutAllUseCase },
          { provide: USER_REPOSITORY, useValue: userRepository },
        ],
      }).compile();
      await moduleRef.init();
      deleteUser = moduleRef.get(DeleteUserUseCase);
    });

    it('should not delete the user when revoking the sessions fails', async () => {
      logoutAllUseCase.execute.mockRejectedValue(new Error('db down'));

      await expect(deleteUser.execute('user-1')).rejects.toThrow('db down');
      expect(userRepository.delete).not.toHaveBeenCalled();
    });

    it('should delete the user after revoking the sessions', async () => {
      logoutAllUseCase.execute.mockResolvedValue(undefined);

      await deleteUser.execute('user-1');

      expect(logoutAllUseCase.execute).toHaveBeenCalledWith({
        userId: 'user-1',
      });
      expect(userRepository.delete).toHaveBeenCalledWith('user-1');
    });
  });
});
