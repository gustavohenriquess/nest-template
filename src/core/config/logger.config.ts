import type { Request } from 'express';
import { type Params } from 'nestjs-pino';
import { context, trace } from '@opentelemetry/api';
import { getRPCMetadata } from '@opentelemetry/core';
import { RequestContext } from '@/core/infrastructure/context/request-context';
import { getCorrelationId } from '@/core/infrastructure/middleware/correlation-id.middleware';
import {
  isSafeQueryKey,
  redactUrlQuery,
} from '@/core/utils/redact-query.helper';
import { isHealthProbe } from '@/core/infrastructure/telemetry/health-probe';
import { isOtelEnabled, otelResourceAttributes } from './otel.config';

// Applies to every log export, so it must cover a slow Collector too
export const DEFAULT_LOG_EXPORT_TIMEOUT_MS = 2000;
export const logExportTimeoutMs = (): number =>
  Number(process.env.OTEL_LOG_EXPORT_TIMEOUT_MS) ||
  DEFAULT_LOG_EXPORT_TIMEOUT_MS;

const redactFields = [
  'password',
  'password_confirmation',
  'token',
  'accessToken',
  'refreshToken',
  'secret',
  'client_secret',
  'email',
];

const redactPaths = redactFields.flatMap((field) => [
  field,
  `*.${field}`,
  `*.*.${field}`,
  `*.*.*.${field}`,
  `*.*.*.*.${field}`,
  `*.*.*.*.*.${field}`,
]);

export const loggerConfig: Params = {
  pinoHttp: {
    // Same value as the x-correlation-id header and the envelope
    genReqId: (req) => getCorrelationId(req as Request),
    // No access log per liveness or readiness probe
    autoLogging: { ignore: (req) => isHealthProbe(req.url) },
    // On every log of the request (semconv names, to filter by route)
    customProps: (req) => ({ 'http.request.method': req.method }),
    mixin: (mergeObject: { res?: { statusCode?: number } }) => {
      const spanContext = trace.getActiveSpan()?.spanContext();
      // The route template (/api/v1/users/:id) the express instrumentation
      // found; unset before routing and on a 404
      const route = getRPCMetadata(context.active())?.route;
      const statusCode = mergeObject.res?.statusCode;
      return {
        correlationId: RequestContext.correlationId,
        ...(route && { 'http.route': route }),
        // Only the access log carries res
        ...(statusCode && { 'http.response.status_code': statusCode }),
        // pino-opentelemetry-transport turns these into the OTLP record's
        // traceId, spanId and flags, which link the log to its span
        ...(spanContext && {
          trace_id: spanContext.traceId,
          span_id: spanContext.spanId,
          trace_flags: spanContext.traceFlags,
        }),
      };
    },
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'req.headers["x-api-key"]',
        // Login and refresh set the access and refresh JWTs as cookies
        'res.headers["set-cookie"]',
        // Raw client value, up to ~16 KB; the sanitized id is req.id
        'req.headers["x-correlation-id"]',
        // Free-form key=value pairs from the client
        'req.headers.baggage',
        ...redactPaths,
      ],
      censor: '[REDACTED]',
    },
    serializers: {
      // The redirects of the social login carry state, nonce and the error
      // code in the Location query
      res: (res: { headers?: Record<string, unknown> }) => {
        const location = res.headers?.location;
        if (typeof location === 'string') {
          res.headers = { ...res.headers, location: redactUrlQuery(location) };
        }
        return res;
      },
      // A search can carry an e-mail: keep the query keys, hide the values
      // outside the pagination and sorting allowlist
      req: (req: { url: string; query?: Record<string, unknown> }) => {
        req.url = redactUrlQuery(req.url);
        if (req.query) {
          req.query = Object.fromEntries(
            Object.entries(req.query).map(([key, value]) => [
              key,
              isSafeQueryKey(key) ? value : '[REDACTED]',
            ]),
          );
        }
        return req;
      },
    },
    // originalUrl, like the exception filter: req.url loses the mount path
    // (e.g. /api on a 404 route). Outside Express there is only req.url
    customSuccessMessage: (req, res, time) =>
      `${req.method} ${redactUrlQuery((req as Request).originalUrl ?? req.url!)} ${res.statusCode} +${time}ms`,
    customErrorMessage: (req, res, err) =>
      `${req.method} ${redactUrlQuery((req as Request).originalUrl ?? req.url!)} ${res.statusCode} - ${err.message}`,
    transport: {
      targets: [
        // Dev: pretty, readable logs in the terminal
        ...(process.env.NODE_ENV !== 'production'
          ? [
              {
                // require.resolve gives worker threads an absolute path
                target: require.resolve('pino-pretty'),
                level: 'debug',
                options: {
                  singleLine: true,
                  messageFormat:
                    '{if correlationId}[{correlationId}] {end}{if context}[{context}] {end}{msg}{if trace}\n{trace}{end}',
                  ignore:
                    'pid,hostname,req,res,responseTime,correlationId,context,trace,trace_id,span_id,trace_flags,http\\.route,http\\.request\\.method,http\\.response\\.status_code',
                },
              },
            ]
          : [
              {
                // Production: structured JSON on stdout, independent of the Collector
                target: 'pino/file',
                level: 'info',
                options: { destination: 1 },
              },
            ]),
        // With OTEL_ENABLED: ship logs to the Collector over OTLP
        ...(isOtelEnabled()
          ? [
              {
                // require.resolve gives worker threads an absolute path
                target: require.resolve('pino-opentelemetry-transport'),
                level: 'info',
                options: {
                  resourceAttributes: {
                    'service.name':
                      process.env.OTEL_SERVICE_NAME || 'nest-template',
                    ...otelResourceAttributes(),
                  },
                  logRecordProcessorOptions: {
                    recordProcessorType: 'batch',
                    exporterOptions: {
                      protocol: 'http',
                      httpExporterOptions: {
                        url:
                          process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT ||
                          `${process.env.OTEL_EXPORTER_OTLP_ENDPOINT || 'http://localhost:4318'}/v1/logs`,
                        // pino blocks process.exit until this transport closes,
                        // which waits for the last export. LifecycleService
                        // gives the SDK shutdown 5 s minus this timeout
                        timeoutMillis: logExportTimeoutMs(),
                      },
                    },
                  },
                },
              },
            ]
          : []),
      ],
    },
  },
};
