import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { NodeSDK } from '@opentelemetry/sdk-node';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace';
import {
  createInstrumentations,
  createOtelLifecycle,
} from '@/core/infrastructure/telemetry/otel-sdk';
import { register as registerEsmHooks } from 'import-in-the-middle/register-hooks.mjs';

// NestJS 12 ships @nestjs/core and @nestjs/platform-express as ESM, which the
// express and Nest instrumentations only patch through the loader hooks that
// createOtelLifecycle registers. Nest is imported only after the SDK starts
// (type imports above are erased), like main.ts does after ./tracing
describe('OpenTelemetry instrumentation (e2e)', () => {
  const exporter = new InMemorySpanExporter();
  const otel = createOtelLifecycle(true, undefined, {
    registerEsmHooks,
    buildSdk: () =>
      new NodeSDK({
        spanProcessors: [new SimpleSpanProcessor({ exporter })],
        instrumentations: createInstrumentations(),
      }),
    startHostMetrics: () => {},
  });
  let app: INestApplication;

  beforeAll(async () => {
    otel.start();
    const { E2EHelper } = await import('./utils/e2e-helper.js');
    app = await new E2EHelper().bootstrap();
  });

  afterAll(async () => {
    await app.close();
    await otel.shutdown();
  });

  it('records express and Nest spans with http.route', async () => {
    await request(app.getHttpServer() as never)
      .get('/api/v1/health')
      .expect(200);

    const spans = exporter.getFinishedSpans();
    const routeOf = (scope: string) =>
      spans
        .filter((span) => span.instrumentationScope.name.endsWith(scope))
        .map((span) => span.attributes['http.route']);

    expect(routeOf('instrumentation-express')).toContain('/api/v1/health');
    expect(routeOf('instrumentation-nestjs-core')).toContain('/api/v1/health');
  });
});
