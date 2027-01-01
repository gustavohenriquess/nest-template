import { createHash } from 'node:crypto';
import type { Mock } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import * as client from 'openid-client';
import type * as OpenIdClient from 'openid-client';
import { type OidcLoginError } from '@/auth/domain/oidc';
import { OidcClientService } from './oidc-client.service';
import type { OidcTransaction } from './oidc-transaction.codec';
import type { PrismaOidcTransactionRepository } from '@/auth/infrastructure/persistence/prisma/prisma-oidc-transaction.repository';

vi.mock('openid-client', async (importOriginal) => ({
  ...(await importOriginal<typeof OpenIdClient>()),
  discovery: vi.fn(),
  buildAuthorizationUrl: vi.fn(),
  authorizationCodeGrant: vi.fn(),
}));

const discovery = client.discovery as Mock;
const buildAuthorizationUrl = client.buildAuthorizationUrl as Mock;
const authorizationCodeGrant = client.authorizationCodeGrant as Mock;

const values: Record<string, unknown> = {
  OIDC_CALLBACK_BASE_URL: 'https://api.example.test/',
  OIDC_HTTP_TIMEOUT_MS: 4500,
  OIDC_TRANSACTION_TTL: 600_000,
  OIDC_GOOGLE_CLIENT_ID: 'google-client',
  OIDC_GOOGLE_CLIENT_SECRET: 'google-secret',
};
const config = {
  get: (key: string) => values[key],
  getOrThrow: (key: string) => values[key],
} as unknown as ConfigService;

const reasonOf = async (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: OidcLoginError) => error.reason,
  );

describe('OidcClientService', () => {
  let service: OidcClientService;
  const consumed = { consume: vi.fn(), cleanupExpired: vi.fn() };
  const configuration = { serverMetadata: () => ({}) };

  beforeEach(() => {
    vi.clearAllMocks();
    discovery.mockResolvedValue(configuration);
    buildAuthorizationUrl.mockReturnValue(new URL('https://idp/authorize'));
    consumed.consume.mockResolvedValue(true);
    service = new OidcClientService(
      config,
      consumed as unknown as PrismaOidcTransactionRepository,
    );
  });

  describe('authorize', () => {
    it('should build the URL with PKCE S256, state, nonce and the callback, discovering once', async () => {
      const { url, transaction } = await service.authorize('google', '/painel');
      await service.authorize('google', null);

      expect(url.href).toBe('https://idp/authorize');
      expect(transaction.jti).toMatch(/^[0-9a-f-]{36}$/);
      expect(transaction).toMatchObject({
        provider: 'google',
        redirectPath: '/painel',
      });
      expect(transaction.state).not.toBe(transaction.nonce);
      expect(discovery).toHaveBeenCalledTimes(1);
      expect(discovery).toHaveBeenCalledWith(
        new URL('https://accounts.google.com'),
        'google-client',
        undefined,
        expect.any(Function),
        { timeout: 5 },
      );
      expect(buildAuthorizationUrl).toHaveBeenCalledWith(configuration, {
        scope: 'openid email profile',
        prompt: 'select_account',
        redirect_uri:
          'https://api.example.test/api/v1/auth/oidc/google/callback',
        state: transaction.state,
        nonce: transaction.nonce,
        code_challenge: createHash('sha256')
          .update(transaction.codeVerifier)
          .digest('base64url'),
        code_challenge_method: 'S256',
      });
    });

    it('should report a failed discovery as provider_unavailable and retry it on the next login', async () => {
      discovery.mockRejectedValueOnce(new TypeError('fetch failed'));

      expect(await reasonOf(service.authorize('google', null))).toBe(
        'provider_unavailable',
      );
      await expect(service.authorize('google', null)).resolves.toBeDefined();
      expect(discovery).toHaveBeenCalledTimes(2);
    });
  });

  describe('verify', () => {
    const transaction: OidcTransaction = {
      jti: 'tx-1',
      provider: 'google',
      state: 'state-1',
      nonce: 'nonce-1',
      codeVerifier: 'verifier-1',
      redirectPath: null,
    };
    const params = new URLSearchParams({ code: 'code-1', state: 'state-1' });

    it.each([
      ['no transaction', null, params],
      [
        'a transaction of another provider',
        { ...transaction, provider: 'apple' as const },
        params,
      ],
      [
        'another state',
        transaction,
        new URLSearchParams({ code: 'c', state: 'other' }),
      ],
    ])('should refuse %s with invalid_state', async (_case, tx, query) => {
      expect(await reasonOf(service.verify('google', query, tx))).toBe(
        'invalid_state',
      );
      expect(authorizationCodeGrant).not.toHaveBeenCalled();
    });

    it('should consume the transaction once, for its lifetime, before the exchange', async () => {
      authorizationCodeGrant.mockResolvedValue({
        claims: () => ({ sub: 's' }),
      });

      const before = Date.now();
      await service.verify('google', params, transaction);

      const [jti, expiresAt] = consumed.consume.mock.calls[0] as [string, Date];
      expect(jti).toBe('tx-1');
      expect(expiresAt.getTime()).toBeGreaterThanOrEqual(before + 600_000);
      expect(expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 600_000);
      expect(consumed.consume.mock.invocationCallOrder[0]).toBeLessThan(
        authorizationCodeGrant.mock.invocationCallOrder[0],
      );
    });

    it('should refuse a transaction already consumed (replayed state)', async () => {
      consumed.consume.mockResolvedValue(false);

      expect(
        await reasonOf(service.verify('google', params, transaction)),
      ).toBe('invalid_state');
      expect(authorizationCodeGrant).not.toHaveBeenCalled();
    });

    it('should fail closed when the database does not answer', async () => {
      consumed.consume.mockRejectedValue(new Error('db down'));

      await expect(
        service.verify('google', params, transaction),
      ).rejects.toThrow('db down');
      expect(authorizationCodeGrant).not.toHaveBeenCalled();
    });

    it('should exchange the code with the verifier and check state and nonce', async () => {
      authorizationCodeGrant.mockResolvedValue({
        claims: () => ({ sub: 'sub-1', email: 'a@b.c', email_verified: true }),
      });

      const identity = await service.verify('google', params, transaction);

      expect(identity).toMatchObject({
        provider: 'google',
        subject: 'sub-1',
        email: 'a@b.c',
      });
      const [, currentUrl, checks] = authorizationCodeGrant.mock.calls[0] as [
        unknown,
        URL,
        unknown,
      ];
      expect(currentUrl.href).toBe(
        'https://api.example.test/api/v1/auth/oidc/google/callback?code=code-1&state=state-1',
      );
      expect(checks).toEqual({
        pkceCodeVerifier: 'verifier-1',
        expectedState: 'state-1',
        expectedNonce: 'nonce-1',
        idTokenExpected: true,
      });
    });

    const timeout = Object.assign(new client.ClientError('timed out'), {
      code: 'OAUTH_TIMEOUT',
    });
    const network = new client.ClientError('something went wrong', {
      cause: new TypeError('fetch failed'),
    });
    it.each([
      [
        'the user cancelled',
        new client.AuthorizationResponseError('denied', {
          cause: new URLSearchParams({ error: 'access_denied' }),
        }),
        'access_denied',
      ],
      ['a timeout', timeout, 'provider_unavailable'],
      ['a network failure', network, 'provider_unavailable'],
      [
        'a failed check',
        Object.assign(new client.ClientError('bad nonce'), {
          code: 'OAUTH_JWT_CLAIM_COMPARISON_FAILED',
        }),
        'invalid_token',
      ],
      [
        'a ClientError without code',
        new client.ClientError('odd'),
        'invalid_token',
      ],
      ['any other error', new Error('boom'), 'invalid_token'],
    ])('should map %s to %s', async (_case, error, reason) => {
      authorizationCodeGrant.mockRejectedValue(error);

      expect(
        await reasonOf(service.verify('google', params, transaction)),
      ).toBe(reason);
    });
  });
});
