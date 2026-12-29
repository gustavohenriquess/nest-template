import { randomUUID } from 'node:crypto';
import { Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import { trace, context } from '@opentelemetry/api';
import { RequestContext } from '@/core/infrastructure/context/request-context';

const correlationIdKey = Symbol('correlationId');

type RequestWithCorrelationId = Request & { [correlationIdKey]?: string };

/**
 * The one rule for a request's correlation ID: the x-correlation-id header,
 * else the active OTel trace id, else a UUID. Cached on the request, so the
 * pino-http genReqId (which may run first) and this middleware get the same
 * value for the header, the envelope, the logs and the access log.
 */
export function getCorrelationId(req: Request): string {
  const request = req as RequestWithCorrelationId;
  request[correlationIdKey] ??=
    (req.headers['x-correlation-id'] as string | undefined) ||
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

    // Run the rest of the request within the request context (ALS bridge);
    // JwtStrategy adds the user to this same store
    RequestContext.run({ correlationId }, () => {
      next();
    });
  }
}
