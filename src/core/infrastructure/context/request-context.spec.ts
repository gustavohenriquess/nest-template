import { type Request, type Response } from 'express';
import { RequestContext } from './request-context';
import { CorrelationIdMiddleware } from '@/core/infrastructure/middleware/correlation-id.middleware';
import { loggerConfig } from '@/core/config/logger.config';
import { formatSuccessResponse } from '@/core/interceptors/transform-response.helper';
import type { UserSession } from '@/core/auth/interfaces/user-session.interface';

describe('RequestContext', () => {
  it('should store and retrieve user session', () => {
    const user: UserSession = {
      sub: 'user-1',
      email: 'user1@example.com',
      roles: ['USER'],
      permissions: [],
    };

    RequestContext.run({ correlationId: 'c-1' }, () => {
      RequestContext.user = user;
      expect(RequestContext.user).toEqual(user);
      expect(RequestContext.current?.user).toEqual(user);
      expect(RequestContext.correlationId).toBe('c-1');
    });
  });

  it('should handle undefined store', () => {
    // Attempting to set user outside of run() should not throw but won't store anything
    const user: UserSession = {
      sub: 'user-1',
      email: 'user1@example.com',
      roles: ['USER'],
      permissions: [],
    };

    RequestContext.user = user;
    expect(RequestContext.user).toBeUndefined();
    expect(RequestContext.correlationId).toBeUndefined();
  });

  it('should maintain isolation between parallel executions', async () => {
    const runTask = (id: string) => {
      const user = { sub: id } as UserSession;
      return RequestContext.run({ correlationId: 'c-1' }, async () => {
        RequestContext.user = user;
        // Simulate async work
        await new Promise((resolve) => setTimeout(resolve, 10));
        expect(RequestContext.user?.sub).toBe(id);
      });
    };

    await Promise.all([
      runTask('user-A'),
      runTask('user-B'),
      runTask('user-C'),
    ]);
  });

  it('gives logs and the response envelope the same correlationId', () => {
    const req = {
      headers: { 'x-correlation-id': 'corr-123' },
    } as unknown as Request;
    const setHeader = vi.fn();
    const res = { setHeader } as unknown as Response;
    const mixin = (
      loggerConfig.pinoHttp as { mixin: (mergeObject: object) => object }
    ).mixin;
    let logFields: object | undefined;
    let envelopeId: string | undefined;

    new CorrelationIdMiddleware().use(req, res, () => {
      logFields = mixin({});
      envelopeId = formatSuccessResponse({}, '/x', {}, undefined).meta
        .correlationId;
    });

    expect(setHeader).toHaveBeenCalledWith('x-correlation-id', 'corr-123');
    expect(logFields).toEqual({ correlationId: 'corr-123' });
    expect(envelopeId).toBe('corr-123');
  });
});
