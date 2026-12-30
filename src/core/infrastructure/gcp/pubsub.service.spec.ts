import type { Mock } from 'vitest';
import { type PinoLogger } from 'nestjs-pino';
import { PubSubService } from './pubsub.service';

vi.mock('@google-cloud/pubsub', () => {
  return {
    PubSub: vi.fn(function () {
      return {
        topic: vi.fn().mockReturnValue({
          publishMessage: vi.fn(),
        }),
        createTopic: vi.fn(),
        getTopics: vi.fn(),
        subscription: vi.fn().mockReturnValue({
          on: vi.fn(),
        }),
      };
    }),
  };
});

const mockLogger = {
  setContext: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
} as unknown as PinoLogger;

describe('PubSubService', () => {
  let service: PubSubService;
  let pubsubMock: {
    topic: Mock;
    createTopic: Mock;
    getTopics: Mock;
    subscription: Mock;
  };
  const projectId = 'test-project';

  beforeEach(() => {
    service = new PubSubService(projectId, mockLogger);
    pubsubMock = (service as unknown as { pubsub: typeof pubsubMock }).pubsub;
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('publishMessage', () => {
    it('should publish a message and return messageId', async () => {
      const topicName = 'test-topic';
      const data = { foo: 'bar' };
      const messageId = 'msg-123';
      const topicMock = {
        publishMessage: vi.fn().mockResolvedValue(messageId),
      };
      pubsubMock.topic.mockReturnValue(topicMock);

      const result = await service.publishMessage(topicName, data);

      expect(result).toBe(messageId);
      expect(pubsubMock.topic).toHaveBeenCalledWith(topicName);
      expect(topicMock.publishMessage).toHaveBeenCalledWith({
        data: Buffer.from(JSON.stringify(data)),
      });
    });

    it('should throw error if publishing fails', async () => {
      const topicName = 'test-topic';
      const error = new Error('Publish failed');
      const topicMock = { publishMessage: vi.fn().mockRejectedValue(error) };
      pubsubMock.topic.mockReturnValue(topicMock);

      await expect(service.publishMessage(topicName, {})).rejects.toThrow(
        error,
      );
    });

    it('should throw handled string error if publishing fails', async () => {
      const topicName = 'test-topic';
      const topicMock = {
        publishMessage: vi.fn().mockRejectedValue('String error'),
      };
      pubsubMock.topic.mockReturnValue(topicMock);

      await expect(service.publishMessage(topicName, {})).rejects.toBe(
        'String error',
      );
    });
  });

  describe('checkConnection', () => {
    it('should list one topic without publishing', async () => {
      pubsubMock.getTopics.mockResolvedValue([[]]);

      await service.checkConnection();

      expect(pubsubMock.getTopics).toHaveBeenCalledWith({
        pageSize: 1,
        autoPaginate: false,
      });
      expect(pubsubMock.topic).not.toHaveBeenCalled();
    });

    it('should read the metadata of the given topic', async () => {
      const getMetadata = vi.fn().mockResolvedValue([{}]);
      pubsubMock.topic.mockReturnValue({ getMetadata });

      await service.checkConnection('health-check-topic');

      expect(pubsubMock.topic).toHaveBeenCalledWith('health-check-topic');
      expect(getMetadata).toHaveBeenCalled();
      expect(pubsubMock.getTopics).not.toHaveBeenCalled();
    });

    it('should reject when the given topic does not exist', async () => {
      const notFound = new Error('5 NOT_FOUND: Topic not found');
      pubsubMock.topic.mockReturnValue({
        getMetadata: vi.fn().mockRejectedValue(notFound),
      });

      await expect(
        service.checkConnection('health-check-topic'),
      ).rejects.toThrow(notFound);
    });

    it('should throw if listing fails', async () => {
      const error = new Error('Permission denied');
      pubsubMock.getTopics.mockRejectedValue(error);

      await expect(service.checkConnection()).rejects.toThrow(error);
    });
  });

  describe('createTopic', () => {
    it('should create a topic', async () => {
      const topicName = 'test-topic';
      const topicMock = { name: topicName };
      pubsubMock.createTopic.mockResolvedValue([topicMock]);

      const result = await service.createTopic(topicName);

      expect(result).toBe(topicMock);
      expect(pubsubMock.createTopic).toHaveBeenCalledWith(topicName);
    });

    it('should throw error if creation fails', async () => {
      const topicName = 'test-topic';
      const error = new Error('Creation failed');
      pubsubMock.createTopic.mockRejectedValue(error);

      await expect(service.createTopic(topicName)).rejects.toThrow(error);
    });

    it('should throw handled string error if creation fails', async () => {
      const topicName = 'test-topic';
      pubsubMock.createTopic.mockRejectedValue('String error');

      await expect(service.createTopic(topicName)).rejects.toBe('String error');
    });
  });

  describe('listenForMessages', () => {
    it('should set up listeners for messages', async () => {
      const subscriptionName = 'test-sub';
      const handler = vi.fn();
      const subscriptionMock = {
        on: vi.fn(),
      };
      pubsubMock.subscription.mockReturnValue(subscriptionMock);

      await service.listenForMessages(subscriptionName, handler);

      expect(pubsubMock.subscription).toHaveBeenCalledWith(subscriptionName);
      expect(subscriptionMock.on).toHaveBeenCalledWith(
        'message',
        expect.any(Function),
      );
      expect(subscriptionMock.on).toHaveBeenCalledWith(
        'error',
        expect.any(Function),
      );

      // Simulate message
      const messageHandler = (
        subscriptionMock.on.mock.calls.find(
          (call: unknown[]) => call[0] === 'message',
        ) as [string, (msg: unknown) => void]
      )[1];
      const message = { id: 'msg-1', ack: vi.fn() };
      messageHandler(message);
      expect(handler).toHaveBeenCalledWith(message);

      // Simulate error
      const errorHandler = (
        subscriptionMock.on.mock.calls.find(
          (call: unknown[]) => call[0] === 'error',
        ) as [string, (err: unknown) => void]
      )[1];
      errorHandler(new Error('error'));
      errorHandler('string error');
    });

    it('should handle error if setup fails', async () => {
      const subscriptionName = 'test-sub';
      const error = new Error('Setup failed');
      pubsubMock.subscription.mockImplementation(() => {
        throw error;
      });

      await service.listenForMessages(subscriptionName, vi.fn());

      expect(pubsubMock.subscription).toHaveBeenCalledWith(subscriptionName);
    });

    it('should handle string error if setup fails', async () => {
      const subscriptionName = 'test-sub';
      pubsubMock.subscription.mockImplementation(() => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw 'String error setup failed';
      });

      await service.listenForMessages(subscriptionName, vi.fn());

      expect(pubsubMock.subscription).toHaveBeenCalledWith(subscriptionName);
    });
  });
});
