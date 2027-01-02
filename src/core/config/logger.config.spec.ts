import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import pino from 'pino';
import pinoHttp, { type Options as PinoHttpLibOptions } from 'pino-http';
import { context, trace } from '@opentelemetry/api';
import { RPCType, setRPCMetadata } from '@opentelemetry/core';
import { NodeSDK } from '@opentelemetry/sdk-node';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace';
import { loggerConfig } from './logger.config';
import { RequestContext } from '@/core/infrastructure/context/request-context';
import { otelResourceAttributes } from './otel.config';

interface PinoTransportTarget {
  target: string;
  level?: string;
  options?: {
    resourceAttributes: Record<string, string>;
    logRecordProcessorOptions: {
      recordProcessorType: string;
      exporterOptions: {
        protocol: string;
        httpExporterOptions: { url: string; timeoutMillis: number };
      };
    };
  };
}

interface PinoTransportOptions {
  targets: PinoTransportTarget[];
}

interface PinoHttpOptions {
  genReqId?: (req: unknown) => string;
  customProps?: (req: { method?: string }) => Record<string, unknown>;
  mixin?: (mergeObject: object) => Record<string, unknown>;
  customSuccessMessage?: (req: unknown, res: unknown, time: number) => string;
  customErrorMessage?: (req: unknown, res: unknown, err: Error) => string;
  transport?: PinoTransportOptions;
  redact?: {
    paths: string[];
    censor: string;
  };
}

/**
 * Serves one request through pino-http with this config (stdout and OTLP get
 * the same record) and returns the access log lines.
 */
const captureAccessLog = async (
  path: string,
  {
    headers = {},
    respond = (res) => res.end(),
    parseQuery = false,
  }: {
    headers?: Record<string, string>;
    respond?: (res: ServerResponse) => void;
    // Express parses req.query; plain node:http leaves it undefined
    parseQuery?: boolean;
  } = {},
): Promise<string[]> => {
  const lines: string[] = [];
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { transport, ...options } = loggerConfig.pinoHttp as PinoHttpLibOptions;
  const logger = pinoHttp(
    options,
    new Writable({
      write(chunk: Buffer, _encoding, done) {
        lines.push(chunk.toString());
        done();
      },
    }),
  );
  const server = createServer((req, res) => {
    if (parseQuery) {
      Object.assign(req, {
        query: Object.fromEntries(
          new URL(req.url ?? '/', 'http://localhost').searchParams,
        ),
      });
    }
    logger(req, res);
    respond(res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      headers,
      redirect: 'manual',
    });
    await response.text();
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  return lines;
};

describe('loggerConfig', () => {
  // Express strips the mount path from url; the log uses originalUrl
  const mockReq = {
    method: 'GET',
    url: '/v1/test',
    originalUrl: '/api/v1/test',
    headers: {},
  };

  const mockRes = {
    statusCode: 200,
  };

  describe('pinoHttp options', () => {
    // Cast to local interface for type safety in tests
    const pinoHttp = loggerConfig.pinoHttp as PinoHttpOptions;

    describe('redact', () => {
      it('should be configured with sensitive paths and [REDACTED] censor', () => {
        expect(pinoHttp.redact).toBeDefined();
        expect(pinoHttp.redact?.censor).toBe('[REDACTED]');
        expect(pinoHttp.redact?.paths).toEqual(
          expect.arrayContaining([
            'req.headers.authorization',
            'req.headers.cookie',
            'req.headers["x-api-key"]',
            'password',
            'password_confirmation',
            'token',
            'accessToken',
            'refreshToken',
            'secret',
            'client_secret',
          ]),
        );
      });

      // Debt 129 review: the raw header (up to ~16 KB) was logged in
      // req.headers twice per request; the sanitized id is req.id
      it('should not log the raw x-correlation-id header', () => {
        const lines: string[] = [];
        const logger = pino(
          { redact: pinoHttp.redact },
          new Writable({
            write(chunk: Buffer, _encoding, done) {
              lines.push(chunk.toString());
              done();
            },
          }),
        );

        logger.info({
          req: {
            id: 'safe-id',
            headers: { 'x-correlation-id': 'x'.repeat(16000) },
          },
        });

        const logged = JSON.parse(lines[0]) as {
          req: { id: string; headers: Record<string, string> };
        };
        expect(logged.req.headers['x-correlation-id']).toBe('[REDACTED]');
        expect(logged.req.id).toBe('safe-id');
      });
    });

    describe('access log', () => {
      it('should carry the method and the status code for filtering by route', async () => {
        const lines = await captureAccessLog('/api/v1/users', {
          respond: (res) => {
            res.statusCode = 201;
            res.end();
          },
        });

        expect(JSON.parse(lines[0])).toMatchObject({
          'http.request.method': 'GET',
          'http.response.status_code': 201,
        });
      });

      const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.c2lnbmF0dXJl';

      // Debt 140: login and refresh logged both JWTs from Set-Cookie
      it('should not log the JWTs of the Set-Cookie response header', async () => {
        const lines = await captureAccessLog('/api/v1/auth/login', {
          respond: (res) => {
            res.setHeader('Set-Cookie', [
              `accessToken=${jwt}; Path=/; HttpOnly`,
              `refreshToken=${'f'.repeat(64)}; Path=/api/v1/auth; HttpOnly`,
            ]);
            res.end();
          },
        });

        expect(lines).toHaveLength(1);
        expect(lines[0]).not.toContain('eyJ');
        expect(lines[0]).not.toContain('f'.repeat(64));
        const logged = JSON.parse(lines[0]) as {
          res: { headers: Record<string, unknown> };
        };
        expect(logged.res.headers['set-cookie']).toBe('[REDACTED]');
      });

      it('should hide the state and nonce of a social login redirect', async () => {
        const lines = await captureAccessLog(
          '/api/v1/auth/oidc/google/authorize',
          {
            respond: (res) => {
              res.statusCode = 302;
              res.setHeader(
                'Location',
                'https://idp.test/authorize?state=secret-state&nonce=secret-nonce',
              );
              res.end();
            },
          },
        );

        expect(lines).toHaveLength(1);
        expect(lines[0]).not.toContain('secret-state');
        expect(lines[0]).not.toContain('secret-nonce');
        const logged = JSON.parse(lines[0]) as {
          res: { headers: Record<string, unknown> };
        };
        expect(logged.res.headers.location).toBe(
          'https://idp.test/authorize?state=REDACTED&nonce=REDACTED',
        );
      });

      it('should not log the Authorization and Cookie request headers', async () => {
        const lines = await captureAccessLog('/api/v1/users', {
          headers: {
            authorization: `Bearer ${jwt}`,
            cookie: `accessToken=${jwt}`,
          },
        });

        expect(lines).toHaveLength(1);
        expect(lines[0]).not.toContain('eyJ');
      });
    });

    // Debt 147: the client baggage went to the log as is
    it('should not log the baggage request header', async () => {
      const lines = await captureAccessLog('/api/v1/users', {
        headers: { baggage: 'tenant=acme,userId=42' },
      });

      expect(lines).toHaveLength(1);
      expect(lines[0]).not.toContain('acme');
      const logged = JSON.parse(lines[0]) as {
        req: { headers: Record<string, unknown> };
      };
      expect(logged.req.headers.baggage).toBe('[REDACTED]');
    });

    describe('query string', () => {
      const path = '/api/v1/users?page=1&search=admin%40admin.com';

      // Debt 141: a search by e-mail went to the message, req.url and req.query
      it.each([
        ['with req.query (Express)', true],
        ['without req.query', false],
      ])(
        'should keep the e-mail of the query out of the log %s',
        async (_label, parseQuery) => {
          const lines = await captureAccessLog(path, { parseQuery });

          expect(lines).toHaveLength(1);
          expect(lines[0]).not.toMatch(/admin(@|%40)admin\.com/);
          const logged = JSON.parse(lines[0]) as {
            msg: string;
            req: { url: string; query: unknown };
          };
          expect(logged.msg).toMatch(
            /^GET \/api\/v1\/users\?page=1&search=REDACTED 200 \+\d+ms$/,
          );
          expect(logged.req.url).toBe('/api/v1/users?page=1&search=REDACTED');
          expect(logged.req.query).toEqual(
            parseQuery ? { page: '1', search: '[REDACTED]' } : undefined,
          );
        },
      );

      it('should use req.url in the error message outside Express', () => {
        const message = pinoHttp.customErrorMessage!(
          { method: 'GET', url: path, headers: {} },
          { statusCode: 500 },
          new Error('boom'),
        );
        expect(message).toBe(
          'GET /api/v1/users?page=1&search=REDACTED 500 - boom',
        );
      });

      it('should hide the query values in the error message', () => {
        const message = pinoHttp.customErrorMessage!(
          { ...mockReq, url: path, originalUrl: path },
          { statusCode: 500 },
          new Error('boom'),
        );
        expect(message).toBe(
          'GET /api/v1/users?page=1&search=REDACTED 500 - boom',
        );
      });
    });

    describe('genReqId', () => {
      it('should return x-correlation-id from headers if present', () => {
        const req = {
          headers: { 'x-correlation-id': 'existing-id' },
        };
        if (!pinoHttp.genReqId) {
          throw new Error('genReqId not found');
        }
        expect(pinoHttp.genReqId(req)).toBe('existing-id');
      });

      it('should generate a new randomUUID if x-correlation-id is missing', () => {
        const req = { headers: {} };

        const id = pinoHttp.genReqId!(req);
        expect(id).toBeDefined();
        expect(typeof id).toBe('string');
        // Validate it's a UUID (basic check)
        expect(id.split('-').length).toBe(5);
      });
    });

    describe('mixin', () => {
      it('should return correlationId from RequestContext', () => {
        const result = RequestContext.run({ correlationId: 'mock-id' }, () =>
          pinoHttp.mixin!({}),
        );
        expect(result).toEqual({ correlationId: 'mock-id' });
      });

      it('should add the status code only to the access log', () => {
        expect(pinoHttp.mixin!({ res: { statusCode: 404 } })).toMatchObject({
          'http.response.status_code': 404,
        });
        expect(
          pinoHttp.mixin!({ msg: 'inside the handler' }),
        ).not.toHaveProperty('http.response.status_code');
      });

      // Debt 144: the log carries the ids of the span it was written in
      describe('inside an active span', () => {
        const sdk = new NodeSDK({
          spanProcessors: [
            new SimpleSpanProcessor({ exporter: new InMemorySpanExporter() }),
          ],
          metricReaders: [],
          logRecordProcessors: [],
          instrumentations: [],
          autoDetectResources: false,
        });

        beforeAll(() => sdk.start());
        afterAll(() => sdk.shutdown());

        it('should add the route template the express instrumentation found', () => {
          const span = trace.wrapSpanContext({
            traceId: '0a'.repeat(16),
            spanId: '0b'.repeat(8),
            traceFlags: 1,
          });
          const ctx = setRPCMetadata(context.active(), {
            type: RPCType.HTTP,
            route: '/api/v1/users/:id',
            span,
          });

          expect(context.with(ctx, () => pinoHttp.mixin!({}))).toMatchObject({
            'http.route': '/api/v1/users/:id',
          });
        });

        it('should log trace_id, span_id and trace_flags of the span', () => {
          const lines: string[] = [];
          const logger = pino(
            { mixin: pinoHttp.mixin },
            new Writable({
              write(chunk: Buffer, _encoding, done) {
                lines.push(chunk.toString());
                done();
              },
            }),
          );

          const spanContext = trace
            .getTracer('logger-config-spec')
            .startActiveSpan('unit-of-work', (span) => {
              RequestContext.run({ correlationId: 'corr-144' }, () =>
                logger.info('inside the span'),
              );
              span.end();
              return span.spanContext();
            });

          expect(JSON.parse(lines[0])).toMatchObject({
            msg: 'inside the span',
            correlationId: 'corr-144',
            trace_id: spanContext.traceId,
            span_id: spanContext.spanId,
            trace_flags: 1,
          });
        });
      });
    });

    describe('customSuccessMessage', () => {
      it('should return a formatted string with method, url, status and time', () => {
        const time = 100;
        const message = pinoHttp.customSuccessMessage!(mockReq, mockRes, time);
        expect(message).toBe('GET /api/v1/test 200 +100ms');
      });
    });

    describe('customErrorMessage', () => {
      it('should return a formatted string with method, url, status and error message', () => {
        const error = new Error('Something went wrong');
        const message = pinoHttp.customErrorMessage!(mockReq, mockRes, error);
        expect(message).toBe('GET /api/v1/test 200 - Something went wrong');
      });
    });

    // Debt 152: one access log per liveness or readiness probe
    it('should log no access line for the health probe', async () => {
      expect(await captureAccessLog('/api/v1/health')).toEqual([]);

      const lines = await captureAccessLog('/api/v1/health/integrations');
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain('GET /api/v1/health/integrations 200');
    });

    describe('transport targets', () => {
      const originalEnv = { ...process.env };

      // The config is read at import time, so each test imports a fresh copy
      // with only the variables it sets, whatever the shell exports
      const loadTargets = async (env: Record<string, string>) => {
        process.env = { ...originalEnv };
        for (const key of [
          'NODE_ENV',
          'OTEL_ENABLED',
          'OTEL_SERVICE_NAME',
          'OTEL_EXPORTER_OTLP_ENDPOINT',
          'OTEL_EXPORTER_OTLP_LOGS_ENDPOINT',
          'OTEL_LOG_EXPORT_TIMEOUT_MS',
          'OTEL_RESOURCE_ATTRIBUTES',
        ]) {
          delete process.env[key];
        }
        Object.assign(process.env, env);
        vi.resetModules();
        const { loggerConfig: config } = await import('./logger.config.js');
        return (config.pinoHttp as PinoHttpOptions).transport!.targets;
      };
      const otlpTarget = (targets: PinoTransportTarget[]) =>
        targets.find((t) => t.target.includes('pino-opentelemetry-transport'));

      afterEach(() => {
        process.env = { ...originalEnv };
      });

      it('should include pino-pretty when NODE_ENV is not production', async () => {
        const targets = await loadTargets({ NODE_ENV: 'development' });
        expect(
          targets.find((t) => t.target.includes('pino-pretty')),
        ).toBeDefined();
      });

      it('should NOT include pino-pretty when NODE_ENV is production', async () => {
        const targets = await loadTargets({ NODE_ENV: 'production' });
        expect(
          targets.find((t) => t.target.includes('pino-pretty')),
        ).toBeUndefined();
        expect(targets).toContainEqual({
          target: 'pino/file',
          level: 'info',
          options: { destination: 1 },
        });
      });

      it('should leave out the otlp transport outside production by default', async () => {
        expect(
          otlpTarget(await loadTargets({ NODE_ENV: 'development' })),
        ).toBeUndefined();
      });

      it('should keep only stdout in production when OTEL_ENABLED=false', async () => {
        const targets = await loadTargets({
          NODE_ENV: 'production',
          OTEL_ENABLED: 'false',
        });
        expect(targets).toEqual([
          {
            target: 'pino/file',
            level: 'info',
            options: { destination: 1 },
          },
        ]);
      });

      it('should include the otlp transport in production by default', async () => {
        const targets = await loadTargets({ NODE_ENV: 'production' });
        expect(otlpTarget(targets)?.level).toBe('info');
      });

      describe('OTLP transport options branches', () => {
        it('should use default values when environment variables are missing', async () => {
          const options = otlpTarget(
            await loadTargets({ OTEL_ENABLED: 'true' }),
          )?.options;

          expect(options?.resourceAttributes['service.name']).toBe(
            'nest-template',
          );
          // Debt 154: package.json, not npm_package_version (unset under
          // node dist/main), and the same values as the spans
          expect(options?.resourceAttributes).toMatchObject(
            otelResourceAttributes(),
          );
          expect(
            options?.resourceAttributes['deployment.environment.name'],
          ).toBe('development');
          expect(
            options?.logRecordProcessorOptions.exporterOptions
              .httpExporterOptions,
          ).toEqual({
            url: 'http://localhost:4318/v1/logs',
            timeoutMillis: 2000,
          });
        });

        it('should use environment variables when provided', async () => {
          const options = otlpTarget(
            await loadTargets({
              OTEL_ENABLED: 'true',
              OTEL_SERVICE_NAME: 'custom-service',
              OTEL_RESOURCE_ATTRIBUTES: 'service.version=1.2.3',
              OTEL_EXPORTER_OTLP_ENDPOINT: 'http://custom-otel:4318',
            }),
          )?.options;

          expect(options?.resourceAttributes['service.name']).toBe(
            'custom-service',
          );
          // Left to the transport's env detector, as in the spans
          expect(options?.resourceAttributes).not.toHaveProperty(
            'service.version',
          );
          expect(
            options?.logRecordProcessorOptions.exporterOptions
              .httpExporterOptions,
          ).toEqual({
            url: 'http://custom-otel:4318/v1/logs',
            timeoutMillis: 2000,
          });
        });

        it('should use the logs endpoint as-is and the export timeout when set', async () => {
          const options = otlpTarget(
            await loadTargets({
              OTEL_ENABLED: 'true',
              OTEL_EXPORTER_OTLP_ENDPOINT: 'http://custom-otel:4318',
              OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: 'http://logs-only:4318/logs',
              OTEL_LOG_EXPORT_TIMEOUT_MS: '7000',
            }),
          )?.options;

          expect(
            options?.logRecordProcessorOptions.exporterOptions
              .httpExporterOptions,
          ).toEqual({ url: 'http://logs-only:4318/logs', timeoutMillis: 7000 });
        });
      });
    });
  });
});
