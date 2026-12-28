import { Global, Module } from '@nestjs/common';
import { EVENT_PUBLISHER } from '@/core/events/event-publisher.port';
import { EventEmitterPublisher } from './event-emitter.publisher';

@Global()
@Module({
  providers: [{ provide: EVENT_PUBLISHER, useClass: EventEmitterPublisher }],
  exports: [EVENT_PUBLISHER],
})
export class EventsModule {}
