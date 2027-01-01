import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { AUTH_TOKEN_TTL } from '@/auth/domain/auth-token-ttl';
import { CLEANABLE_TOKEN_REPOSITORIES } from '@/auth/domain/repositories';
import { PrismaBlacklistRepository } from '@/auth/infrastructure/persistence/prisma/prisma-blacklist.repository';
import { PrismaAccountTokenRepository } from '@/auth/infrastructure/persistence/prisma/prisma-account-token.repository';
import { PrismaLoginAuditRepository } from '@/auth/infrastructure/persistence/prisma/prisma-login-audit.repository';
import { PrismaOidcTransactionRepository } from '@/auth/infrastructure/persistence/prisma/prisma-oidc-transaction.repository';
import { PrismaRefreshTokenRepository } from '@/auth/infrastructure/persistence/prisma/prisma-refresh-token.repository';
import { PrismaSessionRepository } from '@/auth/infrastructure/persistence/prisma/prisma-session.repository';
import {
  authTokenTtlProvider,
  cleanableTokenRepositoriesProvider,
  jwtModuleOptionsFactory,
} from './auth.providers';

const config = new ConfigService({
  JWT_SECRET: 'a-secret-long-enough',
  AUTH_ACCESS_TOKEN_TTL: 15 * 60 * 1000,
  AUTH_REFRESH_TOKEN_TTL: 7 * 24 * 60 * 60 * 1000,
});

describe('jwtModuleOptionsFactory', () => {
  // A test deletes variables CI may set; restore them for the other tests
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('signs with the secret and an exp claim in seconds', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        JwtModule.registerAsync({
          useFactory: jwtModuleOptionsFactory,
          inject: [ConfigService],
          extraProviders: [{ provide: ConfigService, useValue: config }],
        }),
      ],
    }).compile();
    const jwt = moduleRef.get(JwtService);

    const token = jwt.sign({ sub: 'user-1' });
    const payload = jwt.verify<{ iat: number; exp: number }>(token, {
      secret: 'a-secret-long-enough',
    });

    expect(payload.exp - payload.iat).toBe(15 * 60);
  });

  it('fails fast without a secret', () => {
    // ConfigService falls back to process.env, which CI may populate
    delete process.env.JWT_SECRET;
    expect(() =>
      jwtModuleOptionsFactory(
        new ConfigService({ AUTH_ACCESS_TOKEN_TTL: 1000 }),
      ),
    ).toThrow('JWT_SECRET');
  });
});

describe('auth providers', () => {
  const blacklist = { cleanupExpired: vi.fn() };
  const refreshTokens = { cleanupExpired: vi.fn() };
  const sessions = { cleanupExpired: vi.fn() };
  const loginAudits = { cleanupExpired: vi.fn() };
  const oidcTransactions = { cleanupExpired: vi.fn() };
  const accountTokens = { cleanupExpired: vi.fn() };

  const compile = () =>
    Test.createTestingModule({
      providers: [
        { provide: ConfigService, useValue: config },
        { provide: PrismaBlacklistRepository, useValue: blacklist },
        { provide: PrismaRefreshTokenRepository, useValue: refreshTokens },
        { provide: PrismaSessionRepository, useValue: sessions },
        { provide: PrismaLoginAuditRepository, useValue: loginAudits },
        {
          provide: PrismaOidcTransactionRepository,
          useValue: oidcTransactions,
        },
        { provide: PrismaAccountTokenRepository, useValue: accountTokens },
        authTokenTtlProvider,
        cleanableTokenRepositoriesProvider,
      ],
    }).compile();

  it('provides the access and refresh token lifetimes in ms', async () => {
    const moduleRef = await compile();

    expect(moduleRef.get(AUTH_TOKEN_TTL)).toEqual({
      accessTokenMs: 15 * 60 * 1000,
      refreshTokenMs: 7 * 24 * 60 * 60 * 1000,
    });
  });

  it('hands the blacklist, refresh token, session, login audit, used OIDC transaction and account token repositories to the cleanup', async () => {
    const moduleRef = await compile();

    expect(moduleRef.get(CLEANABLE_TOKEN_REPOSITORIES)).toEqual([
      blacklist,
      refreshTokens,
      sessions,
      loginAudits,
      oidcTransactions,
      accountTokens,
    ]);
  });
});
