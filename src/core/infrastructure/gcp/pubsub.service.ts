import { type PinoLogger } from 'nestjs-pino';
import { context, trace } from '@opentelemetry/api';
import { PubSub, type Topic, type Message } from '@google-cloud/pubsub';

export class PubSubService {
  private pubsub: PubSub;

  // Built by a factory provider, so the logger comes from the factory
  constructor(
    projectId: string,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(PubSubService.name);
    // Publish, receive and ack spans (gRPC has no instrumentation), with the
    // trace context in the googclient_traceparent message attribute
    this.pubsub = new PubSub({ projectId, enableOpenTelemetryTracing: true });
    this.logger.info(`PubSubService initialized for project: ${projectId}`);
  }

  async publishMessage(topicName: string, data: unknown): Promise<string> {
    try {
      const dataBuffer = Buffer.from(JSON.stringify(data));
      const messageId = await this.pubsub
        .topic(topicName)
        .publishMessage({ data: dataBuffer });
      this.logger.info(`Message ${messageId} published to topic ${topicName}`);
      return messageId;
    } catch (error) {
      this.logger.error(
        { err: error },
        `Error publishing message to ${topicName}`,
      );
      throw error;
    }
  }

  /**
   * Read-only connectivity check: reads the topic's metadata when a topic is
   * given (rejects with NOT_FOUND if it does not exist), else lists at most
   * one topic.
   */
  async checkConnection(topicName?: string): Promise<void> {
    if (topicName) {
      await this.pubsub.topic(topicName).getMetadata();
      return;
    }
    await this.pubsub.getTopics({ pageSize: 1, autoPaginate: false });
  }

  async createTopic(topicName: string): Promise<Topic> {
    try {
      const [topic] = await this.pubsub.createTopic(topicName);
      this.logger.info(`Topic ${topic.name} created.`);
      return topic;
    } catch (error) {
      this.logger.error({ err: error }, `Error creating topic ${topicName}`);
      throw error;
    }
  }

  async listenForMessages(
    subscriptionName: string,
    messageHandler: (message: Message) => void,
  ) {
    try {
      const subscription = await Promise.resolve(
        this.pubsub.subscription(subscriptionName),
      );

      subscription.on('message', (message: Message) => {
        this.logger.info(`Received message ${message.id}:`);
        // The client's receive span, a child of the publisher's trace: work
        // done by the handler joins that trace instead of starting a new one
        const parent = message.parentSpan;
        context.with(
          parent ? trace.setSpan(context.active(), parent) : context.active(),
          () => messageHandler(message),
        );
      });

      subscription.on('error', (error) => {
        this.logger.error(
          { err: error },
          `Received error from subscription ${subscriptionName}`,
        );
      });

      this.logger.info(
        `Listening for messages on subscription: ${subscriptionName}`,
      );
    } catch (error) {
      this.logger.error(
        { err: error },
        `Failed to initialize listener for ${subscriptionName}`,
      );
    }
  }
}
