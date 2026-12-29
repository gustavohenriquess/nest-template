import { type Context } from '@opentelemetry/api';
import { NodeSDK, tracing } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { ExpressInstrumentation } from '@opentelemetry/instrumentation-express';
import { NestInstrumentation } from '@opentelemetry/instrumentation-nestjs-core';
import { PrismaInstrumentation } from '@prisma/instrumentation';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { HostMetrics } from '@opentelemetry/host-metrics';
import { RequestContext } from './core/infrastructure/context/request-context';
import { isOtelEnabled } from './core/config/otel.config';

// sdk-node re-exports sdk-trace-base, so the processors match the SDK's copy
type SpanProcessor = tracing.SpanProcessor;
type ReadableSpan = tracing.ReadableSpan;
type Span = tracing.Span;

/**
 * Manual implementation of a MultiSpanProcessor since it's not exported publicly in some versions.
 */
class MultiSpanProcessor implements SpanProcessor {
  constructor(private processors: SpanProcessor[]) {}
  onStart(span: Span, parentContext: Context): void {
    this.processors.forEach((processor) =>
      processor.onStart(span, parentContext),
    );
  }
  onEnd(span: ReadableSpan): void {
    this.processors.forEach((processor) => processor.onEnd(span));
  }
  async shutdown(): Promise<void> {
    await Promise.all(this.processors.map((processor) => processor.shutdown()));
  }
  async forceFlush(): Promise<void> {
    await Promise.all(
      this.processors.map((processor) => processor.forceFlush()),
    );
  }
}

/**
 * Custom SpanProcessor to automatically inject Correlation IDs from the RequestContext.
 * This bridges the gap between logs and traces using AsyncLocalStorage (RequestContext).
 */
class BaggageSpanProcessor implements SpanProcessor {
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

const createOtelSDK = () => {
  const otlpEndpoint =
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT || 'http://localhost:4318';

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
    // Using singular spanProcessor with MultiSpanProcessor for maximum compatibility
    spanProcessor: new MultiSpanProcessor([
      new tracing.BatchSpanProcessor(traceExporter),
      new BaggageSpanProcessor(),
    ]),
    metricReader,
    instrumentations: [
      new HttpInstrumentation(),
      new ExpressInstrumentation(),
      new NestInstrumentation(),
      new PrismaInstrumentation(),
    ],
  });
};

// Built at import time (before express/http are required) so the
// instrumentations can patch them. With OTEL_ENABLED=false nothing is built,
// started or exported.
const otelSDK = isOtelEnabled() ? createOtelSDK() : undefined;

export const startOtel = () => {
  if (!otelSDK) return;
  otelSDK.start();
  // Start collecting CPU, Memory, Network, and Disk usage
  new HostMetrics({ name: 'nest-template-host-metrics' }).start();
};

export const shutdownOtel = async (): Promise<void> => {
  await otelSDK?.shutdown();
};
