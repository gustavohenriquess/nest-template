import { Writable } from 'node:stream';
import pino from 'pino';
import { loggerConfig } from './logger.config';
import { RequestContext } from '@/core/infrastructure/context/request-context';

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
  mixin?: (req: unknown, res: unknown) => Record<string, unknown>;
  customSuccessMessage?: (req: unknown, res: unknown, time: number) => string;
  customErrorMessage?: (req: unknown, res: unknown, err: Error) => string;
  transport?: PinoTransportOptions;
  redact?: {
    paths: string[];
    censor: string;
  };
}

describe('loggerConfig', () => {
  const mockReq = {
    method: 'GET',
    url: '/test',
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
          pinoHttp.mixin!(undefined, undefined),
        );
        expect(result).toEqual({ correlationId: 'mock-id' });
      });
    });

    describe('customSuccessMessage', () => {
      it('should return a formatted string with method, url, status and time', () => {
        const time = 100;
        const message = pinoHttp.customSuccessMessage!(mockReq, mockRes, time);
        expect(message).toBe('GET /test 200 +100ms');
      });
    });

    describe('customErrorMessage', () => {
      it('should return a formatted string with method, url, status and error message', () => {
        const error = new Error('Something went wrong');
        const message = pinoHttp.customErrorMessage!(mockReq, mockRes, error);
        expect(message).toBe('GET /test 200 - Something went wrong');
      });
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
          'npm_package_version',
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
          expect(options?.resourceAttributes['service.version']).toBe('0.0.1');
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
              npm_package_version: '1.2.3',
              OTEL_EXPORTER_OTLP_ENDPOINT: 'http://custom-otel:4318',
            }),
          )?.options;

          expect(options?.resourceAttributes['service.name']).toBe(
            'custom-service',
          );
          expect(options?.resourceAttributes['service.version']).toBe('1.2.3');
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
