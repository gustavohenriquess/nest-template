import type { Mock } from 'vitest';
import {
  CorrelationIdMiddleware,
  getCorrelationId,
} from './correlation-id.middleware';
import { type Request, type Response, type NextFunction } from 'express';
import { trace } from '@opentelemetry/api';
import { getRPCMetadata } from '@opentelemetry/core';
import { RequestContext } from '@/core/infrastructure/context/request-context';

vi.mock('@opentelemetry/api', () => ({
  trace: {
    getSpanContext: vi.fn(),
    getSpan: vi.fn(),
  },
  context: {
    active: vi.fn(),
  },
}));

vi.mock('@opentelemetry/core', () => ({
  getRPCMetadata: vi.fn(),
}));

vi.mock('@/core/infrastructure/context/request-context', () => ({
  RequestContext: {
    run: vi.fn((_store: unknown, next: () => unknown) => next()),
  },
}));

describe('CorrelationIdMiddleware', () => {
  let middleware: CorrelationIdMiddleware;
  let req: Partial<Request>;
  let res: Partial<Response>;
  let next: NextFunction;

  beforeEach(() => {
    middleware = new CorrelationIdMiddleware();
    req = { headers: {} };
    res = { setHeader: vi.fn() };
    next = vi.fn();
    vi.clearAllMocks();
  });

  it('should use traceId from OTEL span context if available', () => {
    (trace.getSpanContext as Mock).mockReturnValue({
      traceId: 'otel-trace-id',
    });

    middleware.use(req as Request, res as Response, next);

    const resMock = res as unknown as { setHeader: Mock };
    expect(resMock.setHeader).toHaveBeenCalledWith(
      'x-correlation-id',
      'otel-trace-id',
    );
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const runSpy = RequestContext.run as Mock;
    expect(runSpy).toHaveBeenCalledWith(
      { correlationId: 'otel-trace-id' },
      expect.any(Function),
    );
  });

  it('should prefer x-correlation-id from request headers', () => {
    (trace.getSpanContext as Mock).mockReturnValue({
      traceId: 'otel-trace-id',
    });
    req.headers = { 'x-correlation-id': 'custom-correlation-id' };

    middleware.use(req as Request, res as Response, next);

    const resMock = res as unknown as { setHeader: Mock };
    expect(resMock.setHeader).toHaveBeenCalledWith(
      'x-correlation-id',
      'custom-correlation-id',
    );
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const runSpy = RequestContext.run as Mock;
    expect(runSpy).toHaveBeenCalledWith(
      { correlationId: 'custom-correlation-id' },
      expect.any(Function),
    );
  });

  it.each([
    ['longer than 64 characters', 'a'.repeat(65)],
    ['with other characters', 'bad id'],
    ['sent twice', ['a', 'b']],
  ])(
    'should ignore an x-correlation-id %s and use the trace id',
    (_, header) => {
      (trace.getSpanContext as Mock).mockReturnValue({
        traceId: 'otel-trace-id',
      });
      req.headers = { 'x-correlation-id': header };

      middleware.use(req as Request, res as Response, next);

      const resMock = res as unknown as { setHeader: Mock };
      expect(resMock.setHeader).toHaveBeenCalledWith(
        'x-correlation-id',
        'otel-trace-id',
      );
    },
  );

  it('should set correlation.id attribute on active span', () => {
    const mockSpan = { setAttribute: vi.fn() };
    (trace.getSpanContext as Mock).mockReturnValue({ traceId: 'otel-id' });
    (trace.getSpan as Mock).mockReturnValue(mockSpan);

    middleware.use(req as Request, res as Response, next);

    expect(mockSpan.setAttribute).toHaveBeenCalledWith(
      'correlation.id',
      'otel-id',
    );
  });

  // Debt 143: trace search lists the root span, not the middleware's
  it('should set correlation.id attribute on the root (SERVER) span', () => {
    const rootSpan = { setAttribute: vi.fn() };
    (trace.getSpanContext as Mock).mockReturnValue({ traceId: 'otel-id' });
    (getRPCMetadata as Mock).mockReturnValue({ span: rootSpan });

    middleware.use(req as Request, res as Response, next);

    expect(rootSpan.setAttribute).toHaveBeenCalledWith(
      'correlation.id',
      'otel-id',
    );
  });

  it('should fall back to a UUID when there is no header and no trace (OTel off)', () => {
    (trace.getSpanContext as Mock).mockReturnValue(undefined);

    middleware.use(req as Request, res as Response, next);

    const resMock = res as unknown as { setHeader: Mock };
    const [, id] = resMock.setHeader.mock.calls[0] as [string, string];
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    // eslint-disable-next-line @typescript-eslint/unbound-method
    expect(RequestContext.run as Mock).toHaveBeenCalledWith(
      { correlationId: id },
      expect.any(Function),
    );
  });

  it('should give pino-http genReqId and the middleware the same id, whichever runs first', () => {
    (trace.getSpanContext as Mock).mockReturnValue(undefined);
    const fromLogger = getCorrelationId(req as Request);

    middleware.use(req as Request, res as Response, next);

    const resMock = res as unknown as { setHeader: Mock };
    expect(resMock.setHeader).toHaveBeenCalledWith(
      'x-correlation-id',
      fromLogger,
    );
    expect(getCorrelationId(req as Request)).toBe(fromLogger);
  });
});
