import type { Mock } from 'vitest';
import { trace, ROOT_CONTEXT } from '@opentelemetry/api';
import { type tracing } from '@opentelemetry/sdk-node';
import { RequestContext } from '@/core/infrastructure/context/request-context';
import {
  BaggageSpanProcessor,
  createOtelLifecycle,
  DEFAULT_OTLP_ENDPOINT,
  MultiSpanProcessor,
} from './otel-sdk';

const fakeSpan = () =>
  ({ setAttribute: vi.fn() }) as unknown as Omit<
    tracing.Span,
    'setAttribute'
  > & {
    setAttribute: Mock;
  };

const fakeProcessor = () => {
  const calls = {
    onStart: vi.fn(),
    onEnd: vi.fn(),
    shutdown: vi.fn().mockResolvedValue(undefined),
    forceFlush: vi.fn().mockResolvedValue(undefined),
  };
  return { calls, processor: calls as tracing.SpanProcessor };
};

describe('MultiSpanProcessor', () => {
  it('fans every call out to all processors', async () => {
    const first = fakeProcessor();
    const second = fakeProcessor();
    const multi = new MultiSpanProcessor([first.processor, second.processor]);
    const span = fakeSpan();

    multi.onStart(span, ROOT_CONTEXT);
    multi.onEnd(span);
    await multi.forceFlush();
    await multi.shutdown();

    for (const { calls } of [first, second]) {
      expect(calls.onStart).toHaveBeenCalledWith(span, ROOT_CONTEXT);
      expect(calls.onEnd).toHaveBeenCalledWith(span);
      expect(calls.forceFlush).toHaveBeenCalledTimes(1);
      expect(calls.shutdown).toHaveBeenCalledTimes(1);
    }
  });
});

describe('BaggageSpanProcessor', () => {
  const processor = new BaggageSpanProcessor();

  it('tags the span with the correlation id of the current request', () => {
    const span = fakeSpan();

    RequestContext.run({ correlationId: 'req-123' }, () =>
      processor.onStart(span),
    );

    expect(span.setAttribute).toHaveBeenCalledWith('correlation.id', 'req-123');
  });

  it('leaves spans outside a request untouched', async () => {
    const span = fakeSpan();

    processor.onStart(span);
    processor.onEnd();
    await processor.forceFlush();
    await processor.shutdown();

    expect(span.setAttribute).not.toHaveBeenCalled();
  });
});

describe('createOtelLifecycle', () => {
  const fakeDeps = () => {
    const sdk = {
      start: vi.fn(),
      shutdown: vi.fn().mockResolvedValue(undefined),
    };
    return {
      sdk,
      deps: { buildSdk: vi.fn(() => sdk), startHostMetrics: vi.fn() },
    };
  };

  it('builds nothing and starts nothing when disabled', async () => {
    const { deps } = fakeDeps();

    const otel = createOtelLifecycle(false, 'http://collector:4318', deps);
    otel.start();
    await otel.shutdown();

    expect(deps.buildSdk).not.toHaveBeenCalled();
    expect(deps.startHostMetrics).not.toHaveBeenCalled();
  });

  it('builds the SDK at creation, then starts it with host metrics', async () => {
    const { sdk, deps } = fakeDeps();

    const otel = createOtelLifecycle(true, 'http://collector:4318', deps);
    // Built before start, so the instrumentations patch modules loaded later
    expect(deps.buildSdk).toHaveBeenCalledWith('http://collector:4318');
    expect(sdk.start).not.toHaveBeenCalled();

    otel.start();
    expect(sdk.start).toHaveBeenCalledTimes(1);
    expect(deps.startHostMetrics).toHaveBeenCalledTimes(1);

    await otel.shutdown();
    expect(sdk.shutdown).toHaveBeenCalledTimes(1);
  });

  it.each([[undefined], ['']])(
    'exports to the local collector when the endpoint is %p',
    (endpoint) => {
      const { deps } = fakeDeps();

      createOtelLifecycle(true, endpoint, deps);

      expect(deps.buildSdk).toHaveBeenCalledWith(DEFAULT_OTLP_ENDPOINT);
    },
  );
});

describe('createOtelSDK', () => {
  const originalTimeout = process.env.OTEL_EXPORTER_OTLP_TIMEOUT;

  afterEach(() => {
    if (originalTimeout === undefined) {
      delete process.env.OTEL_EXPORTER_OTLP_TIMEOUT;
    } else {
      process.env.OTEL_EXPORTER_OTLP_TIMEOUT = originalTimeout;
    }
  });

  // Checks the live SDK without ending (and so exporting) a span
  it('registers a tracer provider that tags spans with the correlation id', async () => {
    // Shutdown exports metrics to a closed port; a short timeout stops the
    // exporter retrying for seconds
    process.env.OTEL_EXPORTER_OTLP_TIMEOUT = '100';
    // Default deps: the real SDK and host metrics
    const otel = createOtelLifecycle(true, 'http://127.0.0.1:1');
    otel.start();

    const span = RequestContext.run({ correlationId: 'corr-otel-spec' }, () =>
      trace.getTracer('otel-sdk-spec').startSpan('unit-of-work'),
    ) as unknown as tracing.ReadableSpan;

    expect(span.attributes).toMatchObject({
      'correlation.id': 'corr-otel-spec',
    });
    await otel.shutdown();
  });
});
