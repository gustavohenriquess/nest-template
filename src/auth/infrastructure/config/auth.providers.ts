import { type FactoryProvider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type JwtModuleOptions } from '@nestjs/jwt';
import {
  AUTH_TOKEN_TTL,
  type AuthTokenTtl,
} from '@/auth/domain/auth-token-ttl';
import {
  CLEANABLE_TOKEN_REPOSITORIES,
  type CleanableRepository,
} from '@/auth/domain/repositories';
import { PrismaAccountTokenRepository } from '@/auth/infrastructure/persistence/prisma/prisma-account-token.repository';
import { PrismaBlacklistRepository } from '@/auth/infrastructure/persistence/prisma/prisma-blacklist.repository';
import { PrismaLoginAuditRepository } from '@/auth/infrastructure/persistence/prisma/prisma-login-audit.repository';
import { PrismaOidcTransactionRepository } from '@/auth/infrastructure/persistence/prisma/prisma-oidc-transaction.repository';
import { PrismaRefreshTokenRepository } from '@/auth/infrastructure/persistence/prisma/prisma-refresh-token.repository';
import { PrismaSessionRepository } from '@/auth/infrastructure/persistence/prisma/prisma-session.repository';

// The access token TTL is kept in ms; the JWT exp claim is in seconds
export const jwtModuleOptionsFactory = (
  configService: ConfigService,
): JwtModuleOptions => ({
  secret: configService.getOrThrow<string>('JWT_SECRET'),
  signOptions: {
    expiresIn: configService.getOrThrow<number>('AUTH_ACCESS_TOKEN_TTL') / 1000,
  },
});

export const authTokenTtlProvider: FactoryProvider<AuthTokenTtl> = {
  provide: AUTH_TOKEN_TTL,
  useFactory: (configService: ConfigService): AuthTokenTtl => ({
    accessTokenMs: configService.getOrThrow<number>('AUTH_ACCESS_TOKEN_TTL'),
    refreshTokenMs: configService.getOrThrow<number>('AUTH_REFRESH_TOKEN_TTL'),
  }),
  inject: [ConfigService],
};

// Every repository whose expired rows AuthCleanupService deletes (login
// audits expire after LOGIN_AUDIT_RETENTION_DAYS; used social login
// transactions after OIDC_TRANSACTION_TTL)
export const cleanableTokenRepositoriesProvider: FactoryProvider<
  CleanableRepository[]
> = {
  provide: CLEANABLE_TOKEN_REPOSITORIES,
  useFactory: (...repositories: CleanableRepository[]) => repositories,
  inject: [
    PrismaBlacklistRepository,
    PrismaRefreshTokenRepository,
    PrismaSessionRepository,
    PrismaLoginAuditRepository,
    PrismaOidcTransactionRepository,
    PrismaAccountTokenRepository,
  ],
};
