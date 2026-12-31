/* eslint-disable @typescript-eslint/unbound-method */
import type { Mocked } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import type { PinoLogger } from 'nestjs-pino';
import {
  OidcLoginError,
  type VerifiedExternalIdentity,
} from '@/auth/domain/oidc';
import type { OidcLoginUseCase } from '@/auth/application/use-cases/oidc-login.use-case';
import type { SessionOpenerService } from '@/auth/application/services/session-opener.service';
import type { OidcClientService } from '@/auth/infrastructure/oidc/oidc-client.service';
import type {
  OidcTransaction,
  OidcTransactionCodec,
} from '@/auth/infrastructure/oidc/oidc-transaction.codec';
import { OidcController } from './oidc.controller';

const transaction: OidcTransaction = {
  jti: 'tx-1',
  provider: 'google',
  state: 'state-1',
  nonce: 'nonce-1',
  codeVerifier: 'verifier-1',
  redirectPath: null,
};
const identity = {
  provider: 'google',
  subject: 'sub-1',
} as VerifiedExternalIdentity;
const tokens = {
  accessToken: 'at',
  refreshToken: 'rt',
  accessTokenExpiresAt: new Date(1),
  refreshTokenExpiresAt: new Date(2),
};

const responseMock = () =>
  ({
    cookie: vi.fn(),
    clearCookie: vi.fn(),
    redirect: vi.fn(),
  }) as unknown as Mocked<Response>;
const requestMock = (extra: Partial<Request> = {}) =>
  ({
    method: 'GET',
    originalUrl: '/api/v1/auth/oidc/x',
    headers: { 'user-agent': 'UA' },
    ip: '1.2.3.4',
    cookies: { oidc_tx: 'sealed' },
    ...extra,
  }) as unknown as Request;

describe('OidcController', () => {
  let oidcClient: Mocked<Pick<OidcClientService, 'authorize' | 'verify'>>;
  let codec: Mocked<Pick<OidcTransactionCodec, 'seal' | 'open'>> & {
    ttlMs: number;
  };
  let useCase: Mocked<Pick<OidcLoginUseCase, 'execute'>>;
  let sessionOpener: Mocked<Pick<SessionOpenerService, 'audit'>>;
  let logger: Mocked<Pick<PinoLogger, 'warn'>>;
  let env: Record<string, unknown>;
  let controller: OidcController;

  beforeEach(() => {
    oidcClient = {
      authorize: vi.fn(),
      verify: vi.fn().mockResolvedValue(identity),
    };
    codec = {
      seal: vi.fn().mockReturnValue('sealed'),
      open: vi.fn().mockReturnValue(transaction),
      ttlMs: 600_000,
    };
    useCase = { execute: vi.fn().mockResolvedValue(tokens) };
    sessionOpener = { audit: vi.fn() };
    logger = { warn: vi.fn() };
    env = {
      NODE_ENV: 'production',
      OIDC_GOOGLE_ENABLED: true,
      OIDC_APPLE_ENABLED: true,
      OIDC_SUCCESS_REDIRECT_URL: 'https://app.test/welcome/',
      OIDC_ERROR_REDIRECT_URL: 'https://app.test/login?from=oidc',
    };
    const config = {
      get: (key: string) => env[key],
      getOrThrow: (key: string) => env[key],
    } as unknown as ConfigService;
    controller = new OidcController(
      oidcClient as unknown as OidcClientService,
      codec as unknown as OidcTransactionCodec,
      useCase as unknown as OidcLoginUseCase,
      sessionOpener as unknown as SessionOpenerService,
      config,
      logger as unknown as PinoLogger,
    );
  });

  describe('authorize', () => {
    beforeEach(() => {
      oidcClient.authorize.mockResolvedValue({
        url: new URL('https://idp/authorize?x=1'),
        transaction,
      });
    });

    it('should seal the transaction in oidc_tx and redirect to the provider', async () => {
      const res = responseMock();

      await controller.authorize('google', '/painel?tab=1', requestMock(), res);

      expect(oidcClient.authorize).toHaveBeenCalledWith(
        'google',
        '/painel?tab=1',
      );
      expect(codec.seal).toHaveBeenCalledWith(transaction);
      expect(res.cookie).toHaveBeenCalledWith('oidc_tx', 'sealed', {
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/api/v1/auth/oidc',
        maxAge: 600_000,
      });
      expect(res.redirect).toHaveBeenCalledWith(
        302,
        'https://idp/authorize?x=1',
      );
    });

    it('should use a SameSite=None Secure cookie for Apple, which posts the callback from its site', async () => {
      const res = responseMock();
      env.NODE_ENV = 'development';

      await controller.authorize('apple', undefined, requestMock(), res);

      expect(res.cookie).toHaveBeenCalledWith(
        'oidc_tx',
        'sealed',
        expect.objectContaining({
          sameSite: 'none',
          secure: true,
          httpOnly: true,
        }),
      );
      expect(oidcClient.authorize).toHaveBeenCalledWith('apple', null);
    });

    it.each([
      ['an absolute URL', 'https://evil.test'],
      // Express decodes the query once: %2F%2F and /%5C arrive as these two
      ['a protocol-relative URL', '//evil.test'],
      ['a backslash path', '/\\evil.test'],
      ['a doubly encoded protocol-relative URL', '%2F%2Fevil.test'],
      ['a path with spaces', '/a b'],
      ['a relative path without slash', 'painel'],
      ['a non-string', ['/a', '/b']],
      ['a path that is too long', `/${'a'.repeat(2048)}`],
    ])('should drop a redirect that is %s', async (_case, redirect) => {
      await controller.authorize(
        'google',
        redirect,
        requestMock(),
        responseMock(),
      );

      expect(oidcClient.authorize).toHaveBeenCalledWith('google', null);
    });

    it('should answer 404 for a provider that is off or unknown', async () => {
      env.OIDC_GOOGLE_ENABLED = false;
      for (const provider of ['google', 'github', 'password']) {
        await expect(
          controller.authorize(
            provider,
            undefined,
            requestMock(),
            responseMock(),
          ),
        ).rejects.toThrow(NotFoundException);
      }
      expect(oidcClient.authorize).not.toHaveBeenCalled();
    });

    it('should send the browser back with the reason when the provider is unavailable, without auditing', async () => {
      const res = responseMock();
      oidcClient.authorize.mockRejectedValue(
        new OidcLoginError('provider_unavailable'),
      );

      await controller.authorize('google', undefined, requestMock(), res);

      expect(res.redirect).toHaveBeenCalledWith(
        302,
        'https://app.test/login?from=oidc&error=provider_unavailable',
      );
      expect(sessionOpener.audit).not.toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalledWith(
        { provider: 'google', reason: 'provider_unavailable', userId: null },
        'Social login failed',
      );
    });

    it('should let an unexpected error through', async () => {
      const error = new Error('boom');
      oidcClient.authorize.mockRejectedValue(error);

      await expect(
        controller.authorize(
          'google',
          undefined,
          requestMock(),
          responseMock(),
        ),
      ).rejects.toBe(error);
    });
  });

  describe('callback', () => {
    it('should verify, log in, set the session cookies and redirect to the front end', async () => {
      const res = responseMock();

      await controller.callback(
        'google',
        { code: 'c', state: 'state-1', extra: ['x'] },
        requestMock(),
        res,
      );

      expect(codec.open).toHaveBeenCalledWith('sealed');
      expect(res.clearCookie).toHaveBeenCalledWith(
        'oidc_tx',
        expect.objectContaining({ path: '/api/v1/auth/oidc' }),
      );
      const [provider, params, tx] = oidcClient.verify.mock.calls[0];
      expect([provider, params.toString(), tx]).toEqual([
        'google',
        'code=c&state=state-1',
        transaction,
      ]);
      expect(useCase.execute).toHaveBeenCalledWith(identity, {
        ipAddress: '1.2.3.4',
        userAgent: 'UA',
      });
      expect(res.cookie).toHaveBeenCalledWith(
        'accessToken',
        'at',
        expect.objectContaining({ httpOnly: true, secure: true }),
      );
      expect(res.cookie).toHaveBeenCalledWith(
        'refreshToken',
        'rt',
        expect.objectContaining({ path: '/api/v1/auth' }),
      );
      expect(res.redirect).toHaveBeenCalledWith(
        302,
        'https://app.test/welcome/',
      );
    });

    it('should append the redirect path of the transaction to the success URL', async () => {
      const res = responseMock();
      codec.open.mockReturnValue({ ...transaction, redirectPath: '/painel' });

      await controller.callback('google', {}, requestMock(), res);

      expect(res.redirect).toHaveBeenCalledWith(
        302,
        'https://app.test/welcome/painel',
      );
    });

    it.each(['/%2F%2Fevil.test', '/%5Cevil.test'])(
      'should keep the encoded redirect %s on the front end host',
      async (redirectPath) => {
        const res = responseMock();
        codec.open.mockReturnValue({ ...transaction, redirectPath });

        await controller.callback('google', {}, requestMock(), res);

        const [, location] = res.redirect.mock.calls[0];
        expect(new URL(location).host).toBe('app.test');
        expect(location).toBe(`https://app.test/welcome${redirectPath}`);
      },
    );

    it('should pass no transaction when the cookie is missing, and no metadata it lacks', async () => {
      codec.open.mockReturnValue(null);
      oidcClient.verify.mockRejectedValue(new OidcLoginError('invalid_state'));
      const res = responseMock();

      await controller.callback(
        'google',
        {},
        requestMock({ cookies: undefined, headers: {}, ip: undefined }),
        res,
      );

      expect(codec.open).toHaveBeenCalledWith(undefined);
      expect(sessionOpener.audit).toHaveBeenCalledWith('FAILED', null, null, {
        ipAddress: null,
        userAgent: null,
      });
      expect(res.redirect).toHaveBeenCalledWith(
        302,
        'https://app.test/login?from=oidc&error=invalid_state',
      );
    });

    it('should audit the failure with the user it knows', async () => {
      useCase.execute.mockRejectedValue(
        new OidcLoginError('inactive_user', 'user-1'),
      );
      const res = responseMock();

      await controller.callback('google', {}, requestMock(), res);

      expect(sessionOpener.audit).toHaveBeenCalledWith(
        'FAILED',
        'user-1',
        null,
        expect.any(Object),
      );
      expect(res.cookie).not.toHaveBeenCalled();
    });

    it('should answer 404 for a provider that is off', async () => {
      env.OIDC_GOOGLE_ENABLED = false;
      await expect(
        controller.callback('google', {}, requestMock(), responseMock()),
      ).rejects.toThrow(NotFoundException);
    });

    it('should take the form_post of Apple only', async () => {
      const res = responseMock();
      codec.open.mockReturnValue({ ...transaction, provider: 'apple' });

      await controller.formPostCallback(
        'apple',
        { code: 'c', state: 'state-1', user: '{}' },
        requestMock(),
        res,
      );
      expect(oidcClient.verify.mock.calls[0][1].get('user')).toBe('{}');
      expect(res.redirect).toHaveBeenCalledWith(
        302,
        'https://app.test/welcome/',
      );

      await expect(
        controller.formPostCallback(
          'google',
          {},
          requestMock({ method: 'POST' }),
          responseMock(),
        ),
      ).rejects.toThrow(
        new NotFoundException('Cannot POST /api/v1/auth/oidc/x'),
      );
    });
  });
});
