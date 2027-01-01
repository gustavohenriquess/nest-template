import type { Mock } from 'vitest';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { context, diag, propagation, trace } from '@opentelemetry/api';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
  type ReadableSpan,
  type Span,
} from '@opentelemetry/sdk-trace';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { RequestContext } from '@/core/infrastructure/context/request-context';
import { otelResourceAttributes } from '@/core/config/otel.config';
import {
  BaggageSpanProcessor,
  createInstrumentations,
  createOtelLifecycle,
  createOtelSDK,
  DEFAULT_OTLP_ENDPOINT,
  markAbortedRequest,
  QueryRedactionSpanProcessor,
} from './otel-sdk';

const fakeSpan = () =>
  ({ setAttribute: vi.fn() }) as unknown as Omit<Span, 'setAttribute'> & {
    setAttribute: Mock;
  };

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

// Debt 141: the SERVER span (url.query) and the Nest handler span (url.full)
// carried the e-mail of a search
describe('QueryRedactionSpanProcessor', () => {
  const processor = new QueryRedactionSpanProcessor();
  const spanWith = (attributes: Record<string, unknown>) =>
    ({ attributes, setAttribute: vi.fn() }) as unknown as Omit<
      Span,
      'setAttribute'
    > & { setAttribute: Mock };

  it('hides the query values of url.query and url.full', () => {
    const span = spanWith({
      'url.query': 'page=1&search=admin%40admin.com',
      'url.full': '/api/v1/users?search=admin%40admin.com',
    });

    processor.onStart(span);

    expect(span.setAttribute).toHaveBeenCalledWith(
      'url.query',
      'page=1&search=REDACTED',
    );
    expect(span.setAttribute).toHaveBeenCalledWith(
      'url.full',
      '/api/v1/users?search=REDACTED',
    );
  });

  it('leaves spans without url attributes untouched', async () => {
    const span = spanWith({ 'http.route': '/api/v1/users' });

    processor.onStart(span);
    processor.onEnd();
    await processor.forceFlush();
    await processor.shutdown();

    expect(span.setAttribute).not.toHaveBeenCalled();
  });
});

describe('createInstrumentations', () => {
  // Debt 152: the probe and everything under it is not traced
  it('ignores incoming health probes only', () => {
    const http = createInstrumentations().find(
      (instrumentation) => instrumentation instanceof HttpInstrumentation,
    );
    const ignore = http?.getConfig().ignoreIncomingRequestHook;
    const isIgnored = (url: string) => ignore?.({ url } as IncomingMessage);

    expect(isIgnored('/api/v1/health')).toBe(true);
    expect(isIgnored('/api/v1/health/integrations')).toBe(false);
  });
});

describe('markAbortedRequest', () => {
  const exporter = new InMemorySpanExporter();
  const tracer = new TracerProvider({
    spanProcessors: [new SimpleSpanProcessor({ exporter })],
  }).getTracer('test');
  const request = new IncomingMessage(new Socket());

  // Ends a span as the HTTP instrumentation does once the response closes
  const closeSpan = (response: IncomingMessage | ServerResponse) => {
    const span = tracer.startSpan('GET /api/v1/users/:id');
    markAbortedRequest(span, request, response);
    span.end();
    return exporter.getFinishedSpans()[0].attributes;
  };

  afterEach(() => exporter.reset());

  it('flags a SERVER response closed before it finished', () => {
    // Nothing was written: the client dropped the connection while the
    // handler still waited, and statusCode is the default 200
    const response = new ServerResponse(request);

    expect(closeSpan(response)['http.request.aborted']).toBe(true);
  });

  it('leaves a finished SERVER response alone', () => {
    const response = new ServerResponse(request);
    Object.defineProperty(response, 'writableFinished', { value: true });

    expect(closeSpan(response)).not.toHaveProperty('http.request.aborted');
  });

  it('leaves the response of an outgoing request alone', () => {
    expect(closeSpan(new IncomingMessage(new Socket()))).not.toHaveProperty(
      'http.request.aborted',
    );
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
      deps: {
        registerEsmHooks: vi.fn(),
        buildSdk: vi.fn(() => sdk),
        startHostMetrics: vi.fn(),
      },
    };
  };

  it('builds nothing and starts nothing when disabled', async () => {
    const { deps } = fakeDeps();

    const otel = createOtelLifecycle(false, 'http://collector:4318', deps);
    otel.start();
    await otel.shutdown();

    expect(deps.registerEsmHooks).not.toHaveBeenCalled();
    expect(deps.buildSdk).not.toHaveBeenCalled();
    expect(deps.startHostMetrics).not.toHaveBeenCalled();
  });

  it('builds the SDK at creation, then starts it with host metrics', async () => {
    const { sdk, deps } = fakeDeps();

    const otel = createOtelLifecycle(true, 'http://collector:4318', deps);
    // Hooks registered and SDK built before start, so the instrumentations
    // patch modules loaded later
    expect(deps.registerEsmHooks).toHaveBeenCalledTimes(1);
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
  const originalEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.OTEL_PROPAGATORS;
    // Shutdown exports metrics to a closed port; a short timeout stops the
    // exporter retrying for seconds
    process.env.OTEL_EXPORTER_OTLP_TIMEOUT = '100';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    // Each test starts its own SDK, which registers the API globals again
    trace.disable();
    propagation.disable();
    context.disable();
  });

  // Debt 150: no sampler in code, so OTEL_TRACES_SAMPLER (documented in
  // .env.example and the observability guide) decides what is exported
  it.each([
    { sampler: 'always_off', arg: undefined, sampled: false },
    { sampler: 'parentbased_traceidratio', arg: '0', sampled: false },
    { sampler: 'parentbased_traceidratio', arg: '1', sampled: true },
  ])(
    'records spans as OTEL_TRACES_SAMPLER=$sampler (arg $arg) says',
    async ({ sampler, arg, sampled }) => {
      process.env.OTEL_TRACES_SAMPLER = sampler;
      if (arg !== undefined) process.env.OTEL_TRACES_SAMPLER_ARG = arg;
      const sdk = createOtelSDK('http://127.0.0.1:1');
      sdk.start();

      const span = trace.getTracer('otel-sdk-spec').startSpan('sampled?');

      expect(span.isRecording()).toBe(sampled);
      await sdk.shutdown();
    },
  );

  // NodeSDK skips OTEL_BSP_* when it gets its own span processors
  it('sizes the batch span processor from OTEL_BSP_*', () => {
    process.env.OTEL_BSP_MAX_QUEUE_SIZE = '8192';
    process.env.OTEL_BSP_MAX_EXPORT_BATCH_SIZE = '1024';
    process.env.OTEL_BSP_SCHEDULE_DELAY = '1000';
    process.env.OTEL_BSP_EXPORT_TIMEOUT = '3000';
    const sdk = createOtelSDK('http://127.0.0.1:1') as unknown as {
      _configuration: { spanProcessors: Record<string, unknown>[] };
    };

    expect(sdk._configuration.spanProcessors[0]).toMatchObject({
      _maxQueueSize: 8192,
      _maxExportBatchSize: 1024,
      _scheduledDelayMillis: 1000,
      _exportTimeoutMillis: 3000,
    });
  });

  // Review of #244: 0 or negative would break the processor, as in NodeSDK
  it.each(['0', '-5'])(
    'keeps the SDK default and warns when OTEL_BSP_MAX_QUEUE_SIZE=%s',
    (value) => {
      process.env.OTEL_BSP_MAX_QUEUE_SIZE = value;
      const warn = vi.spyOn(diag, 'warn').mockImplementation(() => undefined);
      const sdk = createOtelSDK('http://127.0.0.1:1') as unknown as {
        _configuration: { spanProcessors: Record<string, unknown>[] };
      };

      expect(sdk._configuration.spanProcessors[0]).toMatchObject({
        _maxQueueSize: 2048,
      });
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(
          `OTEL_BSP_MAX_QUEUE_SIZE (${value}) is invalid`,
        ),
      );
      warn.mockRestore();
    },
  );

  // What an incoming request carries on to the outgoing calls it makes
  const forwardedHeaders = () => {
    const incoming = propagation.extract(context.active(), {
      traceparent: '00-0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a-0b0b0b0b0b0b0b0b-01',
      baggage: 'tenant=acme,userId=42',
    });
    const outgoing: Record<string, string> = {};
    propagation.inject(incoming, outgoing);
    return outgoing;
  };

  // Debt 147: the client baggage went on to the Google APIs
  it('forwards the trace context but not the client baggage', async () => {
    const otel = createOtelLifecycle(true, 'http://127.0.0.1:1');
    otel.start();

    const outgoing = forwardedHeaders();

    expect(outgoing.traceparent).toMatch(/^00-0a0a0a0a/);
    expect(outgoing).not.toHaveProperty('baggage');
    // Passed to the SDK, not written to the shared environment
    expect(process.env.OTEL_PROPAGATORS).toBeUndefined();
    await otel.shutdown();
  });

  it('keeps OTEL_PROPAGATORS as an override', async () => {
    process.env.OTEL_PROPAGATORS = 'tracecontext,baggage';
    const otel = createOtelLifecycle(true, 'http://127.0.0.1:1');
    otel.start();

    expect(forwardedHeaders().baggage).toBe('tenant=acme,userId=42');
    await otel.shutdown();
  });

  // Checks the live SDK without ending (and so exporting) a span
  it('registers a tracer provider that tags spans with the correlation id and hides query values', async () => {
    // Default deps: the real SDK and host metrics
    const otel = createOtelLifecycle(true, 'http://127.0.0.1:1');
    otel.start();

    const span = RequestContext.run({ correlationId: 'corr-otel-spec' }, () =>
      trace.getTracer('otel-sdk-spec').startSpan('unit-of-work'),
    ) as unknown as ReadableSpan;

    expect(span.attributes).toMatchObject({
      'correlation.id': 'corr-otel-spec',
    });

    const client = trace.getTracer('otel-sdk-spec').startSpan('GET', {
      attributes: { 'url.full': 'http://api.local/users?email=a%40b.com' },
    }) as unknown as ReadableSpan;
    expect(client.attributes['url.full']).toBe(
      'http://api.local/users?email=REDACTED',
    );
    // Debt 154: same version and environment as the logs
    expect(span.resource.attributes).toMatchObject(otelResourceAttributes());
    expect(span.resource.attributes).toHaveProperty('service.version');
    await otel.shutdown();
  });
});
