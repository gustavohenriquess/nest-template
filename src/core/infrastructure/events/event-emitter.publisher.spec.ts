import { Injectable } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { EventEmitterModule, OnEvent } from '@nestjs/event-emitter';
import {
  EVENT_PUBLISHER,
  type EventPublisher,
} from '@/core/events/event-publisher.port';
import { EventsModule } from './events.module';

const SWALLOWED = 'test.swallowed';
const PROPAGATED = 'test.propagated';

@Injectable()
class FailingListeners {
  received: unknown[] = [];

  @OnEvent(SWALLOWED)
  swallowed(): never {
    throw new Error('swallowed');
  }

  @OnEvent(PROPAGATED, { suppressErrors: false })
  propagated(event: unknown): Promise<void> {
    this.received.push(event);
    return Promise.reject(new Error('propagated'));
  }
}

describe('EventEmitterPublisher', () => {
  let publisher: EventPublisher;
  let listeners: FailingListeners;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [EventEmitterModule.forRoot(), EventsModule],
      providers: [FailingListeners],
    }).compile();
    moduleRef.useLogger(false);
    await moduleRef.init();
    publisher = moduleRef.get(EVENT_PUBLISHER);
    listeners = moduleRef.get(FailingListeners);
  });

  it('should deliver the event object itself to the listener', async () => {
    const event = { eventName: PROPAGATED, userId: 'u1' };

    await publisher.publish(event).catch(() => undefined);

    expect(listeners.received).toEqual([event]);
  });

  it('should resolve when a default @OnEvent listener throws (errors are suppressed)', async () => {
    await expect(
      publisher.publish({ eventName: SWALLOWED }),
    ).resolves.toBeUndefined();
  });

  it('should reject when the listener opts in with suppressErrors: false', async () => {
    await expect(publisher.publish({ eventName: PROPAGATED })).rejects.toThrow(
      'propagated',
    );
  });
});
