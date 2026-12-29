import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PubSubService } from '@/core/infrastructure/gcp/pubsub.service';
import { Message } from '@google-cloud/pubsub';

@Injectable()
export class PubSubListenerExample implements OnModuleInit, OnModuleDestroy {
  private initTimeout: NodeJS.Timeout | null = null;

  constructor(
    private readonly pubsub: PubSubService,
    @InjectPinoLogger(PubSubListenerExample.name)
    private readonly logger: PinoLogger,
  ) {}

  onModuleInit() {
    // Envolver em um timeout ou try/catch para garantir que não trave o bootstrap
    // Em um template, é melhor ser resiliente a falhas de infra local
    this.initTimeout = setTimeout(() => {
      this.logger.info('Initializing PubSub Listener Example (Delayed)...');
      this.setupListener();
    }, 1000);
  }

  onModuleDestroy() {
    if (this.initTimeout) {
      clearTimeout(this.initTimeout);
    }
  }

  private setupListener() {
    const subscriptionName = 'health-check-subscription';

    try {
      void this.pubsub.listenForMessages(
        subscriptionName,
        (message: Message) => {
          this.handleMessage(message);
        },
      );
    } catch (error) {
      this.logger.error({ err: error }, 'Failed to setup PubSub listener');
    }
  }

  private handleMessage(message: Message) {
    try {
      JSON.parse(message.data.toString());
      // Payloads may carry PII, so only the message id is logged
      this.logger.info({ messageId: message.id }, 'Received PubSub message');
      message.ack();
    } catch (error) {
      this.logger.error(
        { err: error, messageId: message.id },
        'Error handling PubSub message',
      );
      message.ack();
    }
  }
}
