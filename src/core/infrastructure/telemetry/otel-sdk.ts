import { ServerResponse } from 'node:http';
import { diag } from '@opentelemetry/api';
import {
  getNumberFromEnv,
  W3CTraceContextPropagator,
} from '@opentelemetry/core';
import { NodeSDK } from '@opentelemetry/sdk-node';
import {
  defaultResource,
  resourceFromAttributes,
} from '@opentelemetry/resources';
import {
  BatchSpanProcessor,
  type SpanProcessor,
  type Span,
} from '@opentelemetry/sdk-trace';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import {
  HttpInstrumentation,
  type HttpCustomAttributeFunction,
} from '@opentelemetry/instrumentation-http';
import {
  ExpressInstrumentation,
  ExpressLayerType,
} from '@opentelemetry/instrumentation-express';
import { NestInstrumentation } from '@opentelemetry/instrumentation-nestjs-core';
import { IORedisInstrumentation } from '@opentelemetry/instrumentation-ioredis';
import { RuntimeNodeInstrumentation } from '@opentelemetry/instrumentation-runtime-node';
import { PrismaInstrumentation } from '@prisma/instrumentation';
import {
  AggregationType,
  PeriodicExportingMetricReader,
  type ViewOptions,
} from '@opentelemetry/sdk-metrics';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { HostMetrics } from '@opentelemetry/host-metrics';
import { register as registerEsmHooks } from 'import-in-the-middle/register-hooks.mjs';
import { RequestContext } from '@/core/infrastructure/context/request-context';
import {
  redactQueryValues,
  redactUrlQuery,
} from '@/core/utils/redact-query.helper';
import { isHealthProbe } from './health-probe';
import { otelResourceAttributes } from '@/core/config/otel.config';

export const DEFAULT_OTLP_ENDPOINT = 'http://localhost:4318';

/**
 * Custom SpanProcessor to automatically inject Correlation IDs from the RequestContext.
 * This bridges the gap between logs and traces using AsyncLocalStorage (RequestContext).
 */
export class BaggageSpanProcessor implements SpanProcessor {
  onStart(span: Span): void {
    const correlationId = RequestContext.correlationId;
    if (correlationId) {
      span.setAttribute('correlation.id', correlationId);
    }
  }
  onEnd(): void {}
  async shutdown(): Promise<void> {}
  async forceFlush(): Promise<void> {}
}

// url.query on the SERVER span, url.full on the Nest handler and CLIENT spans
const URL_ATTRIBUTES = ['url.query', 'url.full'];

/**
 * Hides every query value before the span is exported: a search can carry an
 * e-mail, and the instrumentations only redact a fixed list of signature
 * params. Instrumentations set these attributes when they start the span.
 */
export class QueryRedactionSpanProcessor implements SpanProcessor {
  onStart(span: Span): void {
    for (const key of URL_ATTRIBUTES) {
      const value = span.attributes[key];
      if (typeof value !== 'string') continue;
      span.setAttribute(
        key,
        key === 'url.query' ? redactQueryValues(value) : redactUrlQuery(value),
      );
    }
  }
  onEnd(): void {}
  async shutdown(): Promise<void> {}
  async forceFlush(): Promise<void> {}
}

/**
 * A client that drops the connection before the response ends still closes the
 * SERVER span, with the default 200 status code and UNSET. Flags it so a stalled,
 * abandoned request does not pass for a success. Client spans get an
 * IncomingMessage here and are left alone.
 */
export const markAbortedRequest: HttpCustomAttributeFunction = (
  span,
  _request,
  response,
) => {
  if (response instanceof ServerResponse && !response.writableFinished) {
    span.setAttribute('http.request.aborted', true);
  }
};

export const createInstrumentations = () => [
  // An ignored request also suppresses the Express, Nest and Prisma spans
  // under it: a health probe made 14 spans
  new HttpInstrumentation({
    ignoreIncomingRequestHook: (req) => isHealthProbe(req.url),
    applyCustomAttributesOnSpan: markAbortedRequest,
  }),
  // One span per middleware (cors, compression, parsers...) was more than half
  // of all spans; the request handler spans keep http.route
  new ExpressInstrumentation({
    ignoreLayersType: [ExpressLayerType.MIDDLEWARE],
  }),
  new NestInstrumentation(),
  new PrismaInstrumentation(),
  // Cache, single-flight, lock and throttler commands. Only spans under a
  // request or job (no orphan traces), and db.query.text holds the command
  // name alone: cache keys can embed query strings with PII
  new IORedisInstrumentation({
    requireParentSpan: true,
    dbStatementSerializer: (command) => command,
  }),
  // Event loop delay and utilization, GC and V8 heap
  new RuntimeNodeInstrumentation(),
];

export const HOST_METRICS_NAME = 'nest-template-host-metrics';

// Keeps the process.* host metrics only: system.* per CPU, state and network
// device is high cardinality and the platform (Cloud Run, k8s) measures it
export const metricViews: ViewOptions[] = [
  {
    meterName: HOST_METRICS_NAME,
    instrumentName: 'system.*',
    aggregation: { type: AggregationType.DROP },
  },
];

// Like NodeSDK's getNonNegativeNumberFromEnv: 0 or a negative value warns
// and falls back to the SDK default
export const positiveNumberFromEnv = (key: string): number | undefined => {
  const value = getNumberFromEnv(key);
  if (value === undefined || value > 0) return value;
  diag.warn(
    `${key} (${value}) is invalid, expected a number greater than 0, using the default`,
  );
  return undefined;
};

export const createOtelSDK = (otlpEndpoint: string): NodeSDK => {
  const traceExporter = new OTLPTraceExporter({
    url: `${otlpEndpoint}/v1/traces`,
  });

  const metricExporter = new OTLPMetricExporter({
    url: `${otlpEndpoint}/v1/metrics`,
  });

  const metricReader = new PeriodicExportingMetricReader({
    exporter: metricExporter,
    exportIntervalMillis: 10000, // Export metrics every 10 seconds
  });

  return new NodeSDK({
    // OTEL_RESOURCE_ATTRIBUTES, detected at start, still overrides these
    resource: defaultResource().merge(
      resourceFromAttributes(otelResourceAttributes()),
    ),
    spanProcessors: [
      // NodeSDK reads OTEL_BSP_* only for the processor it builds itself
      new BatchSpanProcessor({
        exporter: traceExporter,
        maxQueueSize: positiveNumberFromEnv('OTEL_BSP_MAX_QUEUE_SIZE'),
        maxExportBatchSize: positiveNumberFromEnv(
          'OTEL_BSP_MAX_EXPORT_BATCH_SIZE',
        ),
        scheduledDelayMillis: positiveNumberFromEnv('OTEL_BSP_SCHEDULE_DELAY'),
        exportTimeoutMillis: positiveNumberFromEnv('OTEL_BSP_EXPORT_TIMEOUT'),
      }),
      new BaggageSpanProcessor(),
      new QueryRedactionSpanProcessor(),
    ],
    metricReaders: [metricReader],
    views: metricViews,
    instrumentations: createInstrumentations(),
    // Only the W3C trace context crosses process boundaries. The SDK default
    // also propagates baggage, which forwarded whatever a client sent in the
    // baggage header to every outgoing call (Google APIs included); the app
    // sets no baggage of its own. Without a propagator the SDK reads
    // OTEL_PROPAGATORS, which stays an override
    textMapPropagator: process.env.OTEL_PROPAGATORS
      ? undefined
      : new W3CTraceContextPropagator(),
  });
};

// Process CPU and memory (system.* is dropped by metricViews)
export const startHostMetrics = (): void => {
  new HostMetrics({ name: HOST_METRICS_NAME }).start();
};

export interface OtelLifecycle {
  start: () => void;
  shutdown: () => Promise<void>;
}

interface OtelDeps {
  registerEsmHooks: () => void;
  buildSdk: (otlpEndpoint: string) => Pick<NodeSDK, 'start' | 'shutdown'>;
  startHostMetrics: () => void;
}

/**
 * Builds the SDK right away when enabled, so calling this at import time
 * (before express/http are required) lets the instrumentations patch them.
 * When disabled nothing is built, started or exported.
 */
export function createOtelLifecycle(
  enabled: boolean,
  otlpEndpoint: string | undefined,
  deps: OtelDeps = {
    registerEsmHooks,
    buildSdk: createOtelSDK,
    startHostMetrics,
  },
): OtelLifecycle {
  // @nestjs/core, @nestjs/platform-express (ESM since NestJS 12) and the
  // express they import are not loaded through require(), so the express and
  // Nest instrumentations only see them through the import-in-the-middle
  // loader hooks. Synchronous hooks (module.registerHooks) also cover the
  // require(esm) of this CommonJS build, and must be in place before Nest loads.
  if (enabled) deps.registerEsmHooks();
  const sdk = enabled
    ? deps.buildSdk(otlpEndpoint || DEFAULT_OTLP_ENDPOINT)
    : undefined;

  return {
    start: () => {
      if (!sdk) return;
      sdk.start();
      deps.startHostMetrics();
    },
    shutdown: async () => {
      await sdk?.shutdown();
    },
  };
}
