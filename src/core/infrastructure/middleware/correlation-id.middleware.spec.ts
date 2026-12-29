import {
  CorrelationIdMiddleware,
  getCorrelationId,
} from './correlation-id.middleware';
import { type Request, type Response, type NextFunction } from 'express';
import { trace } from '@opentelemetry/api';
import { RequestContext } from '@/core/infrastructure/context/request-context';

jest.mock('@opentelemetry/api', () => ({
  trace: {
    getSpanContext: jest.fn(),
    getSpan: jest.fn(),
  },
  context: {
    active: jest.fn(),
  },
}));

jest.mock('@/core/infrastructure/context/request-context', () => ({
  RequestContext: {
    run: jest.fn((_store: unknown, next: () => unknown) => next()),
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
    res = { setHeader: jest.fn() };
    next = jest.fn();
    jest.clearAllMocks();
  });

  it('should use traceId from OTEL span context if available', () => {
    (trace.getSpanContext as jest.Mock).mockReturnValue({
      traceId: 'otel-trace-id',
    });

    middleware.use(req as Request, res as Response, next);

    const resMock = res as unknown as { setHeader: jest.Mock };
    expect(resMock.setHeader).toHaveBeenCalledWith(
      'x-correlation-id',
      'otel-trace-id',
    );
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const runSpy = RequestContext.run as jest.Mock;
    expect(runSpy).toHaveBeenCalledWith(
      { correlationId: 'otel-trace-id' },
      expect.any(Function),
    );
  });

  it('should prefer x-correlation-id from request headers', () => {
    (trace.getSpanContext as jest.Mock).mockReturnValue({
      traceId: 'otel-trace-id',
    });
    req.headers = { 'x-correlation-id': 'custom-correlation-id' };

    middleware.use(req as Request, res as Response, next);

    const resMock = res as unknown as { setHeader: jest.Mock };
    expect(resMock.setHeader).toHaveBeenCalledWith(
      'x-correlation-id',
      'custom-correlation-id',
    );
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const runSpy = RequestContext.run as jest.Mock;
    expect(runSpy).toHaveBeenCalledWith(
      { correlationId: 'custom-correlation-id' },
      expect.any(Function),
    );
  });

  it('should set correlation.id attribute on active span', () => {
    const mockSpan = { setAttribute: jest.fn() };
    (trace.getSpanContext as jest.Mock).mockReturnValue({ traceId: 'otel-id' });
    (trace.getSpan as jest.Mock).mockReturnValue(mockSpan);

    middleware.use(req as Request, res as Response, next);

    expect(mockSpan.setAttribute).toHaveBeenCalledWith(
      'correlation.id',
      'otel-id',
    );
  });

  it('should fall back to a UUID when there is no header and no trace (OTel off)', () => {
    (trace.getSpanContext as jest.Mock).mockReturnValue(undefined);

    middleware.use(req as Request, res as Response, next);

    const resMock = res as unknown as { setHeader: jest.Mock };
    const [, id] = resMock.setHeader.mock.calls[0] as [string, string];
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    // eslint-disable-next-line @typescript-eslint/unbound-method
    expect(RequestContext.run as jest.Mock).toHaveBeenCalledWith(
      { correlationId: id },
      expect.any(Function),
    );
  });

  it('should give pino-http genReqId and the middleware the same id, whichever runs first', () => {
    (trace.getSpanContext as jest.Mock).mockReturnValue(undefined);
    const fromLogger = getCorrelationId(req as Request);

    middleware.use(req as Request, res as Response, next);

    const resMock = res as unknown as { setHeader: jest.Mock };
    expect(resMock.setHeader).toHaveBeenCalledWith(
      'x-correlation-id',
      fromLogger,
    );
    expect(getCorrelationId(req as Request)).toBe(fromLogger);
  });
});
