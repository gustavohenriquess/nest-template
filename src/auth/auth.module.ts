import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { UsersModule } from '@/users/users.module';
import {
  AUTH_TOKEN_TTL,
  type AuthTokenTtl,
} from '@/auth/domain/auth-token-ttl';
import {
  BLACKLIST_REPOSITORY,
  CLEANABLE_TOKEN_REPOSITORIES,
  LOGIN_AUDIT_REPOSITORY,
  REFRESH_TOKEN_REPOSITORY,
  SESSION_REPOSITORY,
} from '@/auth/domain/repositories';
import { PrismaBlacklistRepository } from '@/auth/infrastructure/persistence/prisma/prisma-blacklist.repository';
import { PrismaRefreshTokenRepository } from '@/auth/infrastructure/persistence/prisma/prisma-refresh-token.repository';
import { PrismaSessionRepository } from '@/auth/infrastructure/persistence/prisma/prisma-session.repository';
import { PrismaLoginAuditRepository } from '@/auth/infrastructure/persistence/prisma/prisma-login-audit.repository';
import { JwtStrategy } from '@/auth/infrastructure/strategies/jwt.strategy';
import { JwtAccessTokenVerifier } from '@/auth/infrastructure/strategies/jwt-access-token.verifier';
import { ACCESS_TOKEN_VERIFIER } from '@/core/auth/interfaces/access-token-verifier.interface';
import { AuthCleanupService } from '@/auth/application/services/auth-cleanup.service';
import { TokenIssuerService } from '@/auth/application/services/token-issuer.service';
import { AuthCleanupScheduler } from '@/auth/infrastructure/schedulers/auth-cleanup.scheduler';
import { LoginAuditListener } from '@/auth/infrastructure/listeners/login-audit.listener';
import { UserDeletedListener } from '@/auth/infrastructure/listeners/user-deleted.listener';
import { LoginUseCase } from '@/auth/application/use-cases/login.use-case';
import { RefreshTokenUseCase } from '@/auth/application/use-cases/refresh-token.use-case';
import { LogoutUseCase } from '@/auth/application/use-cases/logout.use-case';
import { GetSessionsUseCase } from '@/auth/application/use-cases/get-sessions.use-case';
import { RevokeSessionUseCase } from '@/auth/application/use-cases/revoke-session.use-case';
import { LogoutAllUseCase } from '@/auth/application/use-cases/logout-all.use-case';
import { AuthController } from '@/auth/interface/controllers/auth.controller';
import { AuthCleanupController } from '@/auth/interface/controllers/auth-cleanup.controller';
import { ApiKeyGuard } from '@/auth/interface/guards/api-key.guard';
import { JwtAuthGuard } from '@/auth/interface/guards/jwt-auth.guard';
import { PolicyGuard } from '@/auth/interface/guards/policy.guard';

@Module({
  imports: [
    UsersModule,
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      useFactory: (configService: ConfigService) => ({
        secret: configService.getOrThrow<string>('JWT_SECRET'),
        signOptions: {
          expiresIn:
            configService.getOrThrow<number>('AUTH_ACCESS_TOKEN_TTL') / 1000,
        },
      }),
      inject: [ConfigService],
    }),
  ],
  controllers: [AuthController, AuthCleanupController],
  providers: [
    // Global guards protect every route by default, so other modules do not
    // import AuthModule. They run in this order, after the AppModule throttler
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PolicyGuard },
    { provide: APP_GUARD, useClass: ApiKeyGuard },
    {
      provide: AUTH_TOKEN_TTL,
      useFactory: (configService: ConfigService): AuthTokenTtl => ({
        accessTokenMs: configService.getOrThrow<number>(
          'AUTH_ACCESS_TOKEN_TTL',
        ),
        refreshTokenMs: configService.getOrThrow<number>(
          'AUTH_REFRESH_TOKEN_TTL',
        ),
      }),
      inject: [ConfigService],
    },
    JwtStrategy,
    { provide: ACCESS_TOKEN_VERIFIER, useClass: JwtAccessTokenVerifier },
    TokenIssuerService,
    LoginUseCase,
    RefreshTokenUseCase,
    LogoutUseCase,
    GetSessionsUseCase,
    RevokeSessionUseCase,
    LogoutAllUseCase,
    LoginAuditListener,
    UserDeletedListener,
    PrismaBlacklistRepository,
    {
      provide: BLACKLIST_REPOSITORY,
      useExisting: PrismaBlacklistRepository,
    },
    PrismaRefreshTokenRepository,
    {
      provide: REFRESH_TOKEN_REPOSITORY,
      useExisting: PrismaRefreshTokenRepository,
    },
    PrismaSessionRepository,
    {
      provide: SESSION_REPOSITORY,
      useExisting: PrismaSessionRepository,
    },
    {
      provide: LOGIN_AUDIT_REPOSITORY,
      useClass: PrismaLoginAuditRepository,
    },
    {
      provide: CLEANABLE_TOKEN_REPOSITORIES,
      useFactory: (
        blacklistRepository: PrismaBlacklistRepository,
        refreshTokenRepository: PrismaRefreshTokenRepository,
        sessionRepository: PrismaSessionRepository,
      ) => [blacklistRepository, refreshTokenRepository, sessionRepository],
      inject: [
        PrismaBlacklistRepository,
        PrismaRefreshTokenRepository,
        PrismaSessionRepository,
      ],
    },
    AuthCleanupService,
    AuthCleanupScheduler,
  ],
  // The throttler in AppModule identifies the caller to rate limit by user
  exports: [ACCESS_TOKEN_VERIFIER],
})
export class AuthModule {}
