import { JwtService } from '@nestjs/jwt';
import type { ConfigService } from '@nestjs/config';
import { OidcTransactionCodec } from './oidc-transaction.codec';

describe('OidcTransactionCodec', () => {
  const values: Record<string, unknown> = {
    JWT_SECRET: 'jwt-secret-that-is-long-enough',
    OIDC_TRANSACTION_TTL: 600_000,
  };
  const config = {
    getOrThrow: (key: string) => values[key],
  } as unknown as ConfigService;
  // Same module setup as AuthModule: the access token key and TTL
  const jwtService = new JwtService({
    secret: values.JWT_SECRET as string,
    signOptions: { expiresIn: 900 },
  });
  const codec = new OidcTransactionCodec(jwtService, config);
  const transaction = {
    jti: 'tx-1',
    provider: 'google' as const,
    state: 'state',
    nonce: 'nonce',
    codeVerifier: 'verifier',
    redirectPath: '/painel',
  };

  afterEach(() => vi.useRealTimers());

  it('should round-trip the transaction', () => {
    expect(codec.open(codec.seal(transaction))).toEqual(transaction);
    expect(codec.ttlMs).toBe(600_000);
  });

  it('should expire with OIDC_TRANSACTION_TTL', () => {
    vi.useFakeTimers();
    const sealed = codec.seal(transaction);
    vi.advanceTimersByTime(601_000);
    expect(codec.open(sealed)).toBeNull();
  });

  it('should refuse a missing or tampered cookie', () => {
    expect(codec.open(undefined)).toBeNull();
    expect(codec.open(`${codec.seal(transaction)}x`)).toBeNull();
  });

  it('should use a key of its own, so it never verifies as an access token, nor an access token as it', () => {
    const sealed = codec.seal(transaction);
    expect(() => {
      jwtService.verify(sealed);
    }).toThrow();
    expect(codec.open(jwtService.sign({ ...transaction }))).toBeNull();
  });
});
