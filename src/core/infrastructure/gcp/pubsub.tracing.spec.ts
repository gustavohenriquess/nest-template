import { type PinoLogger } from 'nestjs-pino';
import { trace } from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace';
import { PubSub } from '@google-cloud/pubsub';
import { PubSubService } from './pubsub.service';

const logger = {
  setContext: vi.fn(),
  info: vi.fn(),
  error: vi.fn(),
} as unknown as PinoLogger;

type PublishRequest = {
  reqOpts: { messages: { attributes: Record<string, string> }[] };
};

// Debt 146: the real client (gRPC stubbed) under an in-memory exporter. Own
// file, since the client enables its tracing for the whole process
describe('PubSubService tracing', () => {
  const exporter = new InMemorySpanExporter();
  const sdk = new NodeSDK({
    spanProcessors: [new SimpleSpanProcessor({ exporter })],
    instrumentations: [],
    autoDetectResources: false,
  });
  const tracer = () => trace.getTracer('pubsub-tracing-spec');

  beforeAll(() => sdk.start());
  afterEach(() => {
    exporter.reset();
    vi.restoreAllMocks();
  });
  afterAll(() => sdk.shutdown());

  it('publishes inside the caller trace and sends its context with the message', async () => {
    const request = vi
      .spyOn(PubSub.prototype, 'request')
      .mockImplementation((_config, callback) => {
        (callback as (err: null, res: unknown) => void)(null, {
          messageIds: ['m-1'],
        });
      });
    const service = new PubSubService('test-project', logger);

    const traceId = await tracer().startActiveSpan(
      'POST /orders',
      async (parent) => {
        await service.publishMessage('orders', { id: 1 });
        parent.end();
        return parent.spanContext().traceId;
      },
    );

    const [{ reqOpts }] = request.mock.calls[0] as unknown as [PublishRequest];
    expect(reqOpts.messages[0].attributes.googclient_traceparent).toMatch(
      new RegExp(`^00-${traceId}-[0-9a-f]{16}-01$`),
    );
    // The publish RPC batches messages, so it links to each create span
    const spans = exporter.getFinishedSpans();
    const create = spans.find((span) => span.name === 'orders create');
    const send = spans.find((span) => span.name.endsWith('/orders send'));
    expect(create?.spanContext().traceId).toBe(traceId);
    expect(send?.links.map((link) => link.context.spanId)).toContain(
      create?.spanContext().spanId,
    );
  });

  it('runs the message handler under the receive span of the message', async () => {
    const subscription = new PubSub({ projectId: 'test-project' }).subscription(
      'orders-sub',
    );
    // No streaming pull: the test emits the message itself
    vi.spyOn(
      (subscription as unknown as { _subscriber: { open: () => void } })
        ._subscriber,
      'open',
    ).mockImplementation(() => {});
    vi.spyOn(PubSub.prototype, 'subscription').mockReturnValue(subscription);
    const service = new PubSubService('test-project', logger);
    // What the client sets from the googclient_traceparent attribute
    const receive = tracer().startSpan('orders-sub subscribe');
    let active: unknown;

    await service.listenForMessages('orders-sub', () => {
      active = trace.getActiveSpan();
    });
    subscription.emit('message', {
      id: 'm-1',
      parentSpan: receive,
    });
    receive.end();

    expect(active).toBe(receive);
  });
});
