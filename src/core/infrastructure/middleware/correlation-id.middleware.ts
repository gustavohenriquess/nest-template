import { randomUUID } from 'node:crypto';
import { Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import { trace, context } from '@opentelemetry/api';
import { getRPCMetadata } from '@opentelemetry/core';
import { RequestContext } from '@/core/infrastructure/context/request-context';

const correlationIdKey = Symbol('correlationId');

type RequestWithCorrelationId = Request & { [correlationIdKey]?: string };

// The client's id goes to the response, the envelope, the logs and the span
const CLIENT_CORRELATION_ID = /^[A-Za-z0-9._-]{1,64}$/;

function clientCorrelationId(req: Request): string | undefined {
  const header = req.headers['x-correlation-id'];
  return typeof header === 'string' && CLIENT_CORRELATION_ID.test(header)
    ? header
    : undefined;
}

/**
 * The one rule for a request's correlation ID: the x-correlation-id header
 * (up to 64 letters, digits, dots, underscores or hyphens), else the active
 * OTel trace id, else a UUID. Cached on the request, so the
 * pino-http genReqId (which may run first) and this middleware get the same
 * value for the header, the envelope, the logs and the access log.
 */
export function getCorrelationId(req: Request): string {
  const request = req as RequestWithCorrelationId;
  request[correlationIdKey] ??=
    clientCorrelationId(req) ||
    trace.getSpanContext(context.active())?.traceId ||
    randomUUID();
  return request[correlationIdKey];
}

@Injectable()
export class CorrelationIdMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction) {
    const correlationId = getCorrelationId(req);

    res.setHeader('x-correlation-id', correlationId);

    // Sync with OpenTelemetry Span
    const span = trace.getSpan(context.active());
    if (span) {
      span.setAttribute('correlation.id', correlationId);
    }
    // The active span is this middleware's; trace search lists the request's
    // root (SERVER) span, which the HTTP instrumentation keeps in RPC metadata
    getRPCMetadata(context.active())?.span.setAttribute(
      'correlation.id',
      correlationId,
    );

    // Run the rest of the request within the request context (ALS bridge);
    // JwtStrategy adds the user to this same store
    RequestContext.run({ correlationId }, () => {
      next();
    });
  }
}
