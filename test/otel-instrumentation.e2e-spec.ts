import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { hashPassword } from './utils/hash-password';
import { SpanKind, SpanStatusCode } from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  type ReadableSpan,
} from '@opentelemetry/sdk-trace';
import {
  createInstrumentations,
  createOtelLifecycle,
  QueryRedactionSpanProcessor,
} from '@/core/infrastructure/telemetry/otel-sdk';
import { register as registerEsmHooks } from 'import-in-the-middle/register-hooks.mjs';
import type { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';

// Everything a span exports: attributes, events and their attributes
const exported = (spans: ReadableSpan[]) =>
  JSON.stringify(
    spans.map((span) => ({
      name: span.name,
      attributes: span.attributes,
      events: span.events,
    })),
  );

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
        spanProcessors: [
          new SimpleSpanProcessor({ exporter }),
          new QueryRedactionSpanProcessor(),
        ],
        instrumentations: createInstrumentations(),
      }),
    startHostMetrics: () => {},
  });
  let app: INestApplication;
  let prisma: PrismaService;

  beforeEach(() => exporter.reset());

  beforeAll(async () => {
    otel.start();
    const { E2EHelper } = await import('./utils/e2e-helper.js');
    app = await new E2EHelper().bootstrap();
    const prismaModule =
      await import('@/core/infrastructure/persistence/prisma/prisma.service.js');
    prisma = app.get(prismaModule.PrismaService);
  });

  afterAll(async () => {
    await app.close();
    await otel.shutdown();
  });

  it('records express and Nest spans with http.route', async () => {
    await request(app.getHttpServer() as never)
      .post('/api/v1/auth/login')
      .send({})
      .expect(400);

    const spans = exporter.getFinishedSpans();
    const routeOf = (scope: string) =>
      spans
        .filter((span) => span.instrumentationScope.name.endsWith(scope))
        .map((span) => span.attributes['http.route']);

    expect(routeOf('instrumentation-express')).toContain('/api/v1/auth/login');
    expect(routeOf('instrumentation-nestjs-core')).toContain(
      '/api/v1/auth/login',
    );
  });

  // Debt 140: the login response sets both JWTs as cookies
  it('keeps the login tokens and cookies out of the spans', async () => {
    const email = 'otel-login@example.com';
    const password = 'StrongPassword123!';
    await prisma.user.deleteMany({ where: { email } });
    await prisma.user.create({
      data: {
        email,
        name: 'OTel Login',
        password: await hashPassword(password),
        status: 'ACTIVE',
      },
    });

    const res = await request(app.getHttpServer() as never)
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    const { accessToken } = (res.body as { data: { accessToken: string } })
      .data;
    await request(app.getHttpServer() as never)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('Cookie', `accessToken=${accessToken}`)
      .expect(200);

    const spans = exporter.getFinishedSpans();
    expect(spans.map((span) => span.name)).toContain('POST /api/v1/auth/login');
    expect(exported(spans)).not.toContain('eyJ');
    expect(exported(spans)).not.toContain(password);
  });

  // Debt 141: a search by e-mail went to url.query of the SERVER span
  it('keeps the query values out of the spans', async () => {
    await request(app.getHttpServer() as never)
      .get('/api/v1/users?search=admin%40admin.com')
      .expect(401);

    const spans = exporter.getFinishedSpans();
    const server = spans.find((span) => span.name === 'GET /api/v1/users');
    expect(server?.attributes['url.query']).toBe('search=REDACTED');
    expect(exported(spans)).not.toMatch(/admin(@|%40)admin\.com/);
  });

  // Debt 142: the default errorFormat put the calling source lines and
  // absolute paths in exception.message of the span and in the error log
  it('keeps Prisma source lines and paths out of spans and logs', async () => {
    const { PinoLogger } = await import('nestjs-pino');
    const logError = vi.spyOn(PinoLogger.prototype, 'error');
    // A column missing in the database (P2022) on the login lookup
    await prisma.$executeRawUnsafe(
      'ALTER TABLE auth.users RENAME COLUMN name TO name_otel_e2e',
    );
    try {
      await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .send({ email: 'otel-p2022@example.com', password: 'Whatever123!' })
        .expect(500);
    } finally {
      await prisma.$executeRawUnsafe(
        'ALTER TABLE auth.users RENAME COLUMN name_otel_e2e TO name',
      );
    }

    // exception.stacktrace keeps the paths, as any stack does; the message
    // is what the audit found carrying the source lines
    const messages = [
      ...exporter
        .getFinishedSpans()
        .flatMap((span) => span.events)
        .filter((event) => event.name === 'exception')
        .map((event) => String(event.attributes?.['exception.message'])),
      ...logError.mock.calls.map(
        ([obj]) => (obj as { err?: Error }).err?.message,
      ),
    ];
    expect(messages.length).toBeGreaterThan(1);
    for (const message of messages) {
      expect(message).toContain('The column `users.name` does not exist');
      expect(message).not.toMatch(/invocation in|\.js:\d+|\.ts:\d+|→/);
    }
    logError.mockRestore();
  });

  // Debt 151: cors, compression, cookieParser, the body parsers and Nest's
  // own middleware each made a span, 8 of the 13 to 14 per request
  it('records no span per Express middleware', async () => {
    await request(app.getHttpServer() as never)
      .post('/api/v1/auth/login')
      .send({})
      .expect(400);

    const express = exporter
      .getFinishedSpans()
      .filter((span) =>
        span.instrumentationScope.name.endsWith('instrumentation-express'),
      );

    expect(express.map((span) => span.attributes['express.type'])).toEqual([
      'request_handler',
      'request_handler',
      'request_handler',
    ]);
    expect(express.map((span) => span.attributes['http.route'])).toContain(
      '/api/v1/auth/login',
    );
  });

  // Debt 152: each liveness or readiness probe made 14 spans
  it('traces /health/integrations but not the health probe', async () => {
    const server = app.getHttpServer() as never;
    await request(server).get('/api/v1/health').expect(200);
    await request(server).get('/api/v1/health/?probe=1').expect(200);
    // supertest runs in this process, so its CLIENT spans are recorded too
    const appSpans = () =>
      exporter
        .getFinishedSpans()
        .filter((span) => span.kind !== SpanKind.CLIENT)
        .map((span) => span.name);
    expect(appSpans()).toEqual([]);

    await request(server)
      .get('/api/v1/health/integrations')
      .set('x-api-key', process.env.HEALTH_API_KEY as string)
      .expect(200);

    expect(appSpans()).toContain('GET /api/v1/health/integrations');
  });

  // Debt 143: trace search lists root spans, so the root must carry the id.
  // Not /health, which is kept out of traces (debt 152)
  it.each([
    ['the trace id', {}, '0af7651916cd43dd8448eb211c80319c'],
    ['the client id', { 'x-correlation-id': 'support-143' }, 'support-143'],
  ])(
    'tags the root (SERVER) span with %s as correlation.id',
    async (_, headers: Record<string, string>, correlationId) => {
      const traceId = '0af7651916cd43dd8448eb211c80319c';

      await request(app.getHttpServer() as never)
        .get('/api/v1/auth/sessions')
        .set({ traceparent: `00-${traceId}-b7ad6b7169203331-01`, ...headers })
        .expect(401);

      const root = exporter
        .getFinishedSpans()
        .filter((span) => span.kind === SpanKind.SERVER);
      expect(root).toHaveLength(1);
      expect(root[0].spanContext().traceId).toBe(traceId);
      expect(root[0].attributes['correlation.id']).toBe(correlationId);
    },
  );
  // Errors are measured on the SERVER span: the Nest spans record every
  // exception as ERROR, an expected 401 or 404 included, so dashboards and
  // alerts must not count span status below the root
  it('marks a 4xx SERVER span UNSET even when the Nest span is ERROR', async () => {
    await request(app.getHttpServer() as never)
      .get('/api/v1/users')
      .expect(401);

    const spans = exporter.getFinishedSpans();
    const server = spans.find((span) => span.kind === SpanKind.SERVER);
    const nest = spans.find(
      (span) =>
        span.instrumentationScope.name.endsWith(
          'instrumentation-nestjs-core',
        ) && span.name === 'UsersController.findAll',
    );

    expect(server?.status.code).toBe(SpanStatusCode.UNSET);
    expect(server?.attributes['http.response.status_code']).toBe(401);
    expect(server?.attributes['error.type']).toBeUndefined();
    expect(nest?.status.code).toBe(SpanStatusCode.ERROR);
  });
});
