import { Test } from '@nestjs/testing';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { UserCredentialsChangedListener } from './user-credentials-changed.listener';
import { LogoutAllUseCase } from '@/auth/application/use-cases/logout-all.use-case';
import { UserCredentialsChangedEvent } from '@/users/domain/events/user-credentials-changed.event';
import {
  EVENT_PUBLISHER,
  type EventPublisher,
} from '@/core/events/event-publisher.port';
import { EventsModule } from '@/core/infrastructure/events/events.module';

describe('UserCredentialsChangedListener', () => {
  it('should revoke every session of the user', async () => {
    const logoutAllUseCase = { execute: vi.fn().mockResolvedValue(undefined) };
    const listener = new UserCredentialsChangedListener(
      logoutAllUseCase as unknown as LogoutAllUseCase,
    );

    await listener.handle(new UserCredentialsChangedEvent('user-1'));

    expect(logoutAllUseCase.execute).toHaveBeenCalledWith({ userId: 'user-1' });
  });

  // Real EventEmitter2 + @OnEvent: by default @OnEvent swallows listener
  // errors, so this proves a failed revocation reaches the publisher
  it('should reject the publish when the revocation fails', async () => {
    const logoutAllUseCase = {
      execute: vi.fn().mockRejectedValue(new Error('db down')),
    };
    const moduleRef = await Test.createTestingModule({
      imports: [EventEmitterModule.forRoot(), EventsModule],
      providers: [
        UserCredentialsChangedListener,
        { provide: LogoutAllUseCase, useValue: logoutAllUseCase },
      ],
    }).compile();
    await moduleRef.init();

    await expect(
      moduleRef
        .get<EventPublisher>(EVENT_PUBLISHER)
        .publish(new UserCredentialsChangedEvent('user-1')),
    ).rejects.toThrow('db down');
  });
});
