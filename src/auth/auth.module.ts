import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { UsersModule } from '@/users/users.module';
import { MailModule } from '@/core/infrastructure/mail/mail.module';
import { AccountController } from '@/auth/interface/controllers/account.controller';
import { AccountEmailService } from '@/auth/application/services/account-email.service';
import { ForgotPasswordUseCase } from '@/auth/application/use-cases/forgot-password.use-case';
import { ResetPasswordUseCase } from '@/auth/application/use-cases/reset-password.use-case';
import { VerifyEmailUseCase } from '@/auth/application/use-cases/verify-email.use-case';
import { ResendEmailVerificationUseCase } from '@/auth/application/use-cases/resend-email-verification.use-case';
import { UserCreatedListener } from '@/auth/infrastructure/listeners/user-created.listener';
import { PrismaAccountTokenRepository } from '@/auth/infrastructure/persistence/prisma/prisma-account-token.repository';
import {
  ACCOUNT_TOKEN_REPOSITORY,
  BLACKLIST_REPOSITORY,
  EXTERNAL_IDENTITY_REPOSITORY,
  LOGIN_AUDIT_REPOSITORY,
  REFRESH_TOKEN_REPOSITORY,
  SESSION_REPOSITORY,
} from '@/auth/domain/repositories';
import { PrismaBlacklistRepository } from '@/auth/infrastructure/persistence/prisma/prisma-blacklist.repository';
import { PrismaRefreshTokenRepository } from '@/auth/infrastructure/persistence/prisma/prisma-refresh-token.repository';
import { PrismaSessionRepository } from '@/auth/infrastructure/persistence/prisma/prisma-session.repository';
import { PrismaLoginAuditRepository } from '@/auth/infrastructure/persistence/prisma/prisma-login-audit.repository';
import { PrismaExternalIdentityRepository } from '@/auth/infrastructure/persistence/prisma/prisma-external-identity.repository';
import { PrismaOidcTransactionRepository } from '@/auth/infrastructure/persistence/prisma/prisma-oidc-transaction.repository';
import { JwtStrategy } from '@/auth/infrastructure/strategies/jwt.strategy';
import { JwtAccessTokenVerifier } from '@/auth/infrastructure/strategies/jwt-access-token.verifier';
import { ACCESS_TOKEN_VERIFIER } from '@/core/auth/interfaces/access-token-verifier.interface';
import { ACCESS_TOKEN_CODEC } from '@/auth/application/ports/access-token-codec.port';
import { JwtAccessTokenCodec } from '@/auth/infrastructure/tokens/jwt-access-token.codec';
import { LOGIN_LOCKOUT } from '@/auth/application/ports/login-lockout.port';
import { PrismaLoginLockout } from '@/auth/infrastructure/persistence/prisma/prisma-login-lockout.repository';
import { AuthCleanupService } from '@/auth/application/services/auth-cleanup.service';
import { TokenIssuerService } from '@/auth/application/services/token-issuer.service';
import { SessionOpenerService } from '@/auth/application/services/session-opener.service';
import { OidcLoginUseCase } from '@/auth/application/use-cases/oidc-login.use-case';
import { OidcClientService } from '@/auth/infrastructure/oidc/oidc-client.service';
import { OidcTransactionCodec } from '@/auth/infrastructure/oidc/oidc-transaction.codec';
import { OidcController } from '@/auth/interface/controllers/oidc.controller';
import { LoginRejectDelay } from '@/auth/application/services/login-reject-delay.service';
import { AuthCleanupScheduler } from '@/auth/infrastructure/schedulers/auth-cleanup.scheduler';
import { LoginAuditListener } from '@/auth/infrastructure/listeners/login-audit.listener';
import { UserDeletedListener } from '@/auth/infrastructure/listeners/user-deleted.listener';
import { UserCredentialsChangedListener } from '@/auth/infrastructure/listeners/user-credentials-changed.listener';
import { LoginUseCase } from '@/auth/application/use-cases/login.use-case';
import { RefreshTokenUseCase } from '@/auth/application/use-cases/refresh-token.use-case';
import { LogoutUseCase } from '@/auth/application/use-cases/logout.use-case';
import { GetSessionsUseCase } from '@/auth/application/use-cases/get-sessions.use-case';
import { RevokeSessionUseCase } from '@/auth/application/use-cases/revoke-session.use-case';
import { LogoutAllUseCase } from '@/auth/application/use-cases/logout-all.use-case';
import { RemoveUntrustedIdentitiesUseCase } from '@/auth/application/use-cases/remove-untrusted-identities.use-case';
import { AuthController } from '@/auth/interface/controllers/auth.controller';
import { AuthCleanupController } from '@/auth/interface/controllers/auth-cleanup.controller';
import { ApiKeyGuard } from '@/auth/interface/guards/api-key.guard';
import { JwtAuthGuard } from '@/auth/interface/guards/jwt-auth.guard';
import { PolicyGuard } from '@/auth/interface/guards/policy.guard';
import {
  authTokenTtlProvider,
  cleanableTokenRepositoriesProvider,
  jwtModuleOptionsFactory,
} from '@/auth/infrastructure/config/auth.providers';

@Module({
  imports: [
    UsersModule,
    MailModule,
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      useFactory: jwtModuleOptionsFactory,
      inject: [ConfigService],
    }),
  ],
  controllers: [
    AuthController,
    AuthCleanupController,
    AccountController,
    OidcController,
  ],
  providers: [
    // Global guards protect every route by default, so other modules do not
    // import AuthModule. They run in this order, after the AppModule throttler
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PolicyGuard },
    { provide: APP_GUARD, useClass: ApiKeyGuard },
    authTokenTtlProvider,
    JwtStrategy,
    { provide: ACCESS_TOKEN_VERIFIER, useClass: JwtAccessTokenVerifier },
    { provide: ACCESS_TOKEN_CODEC, useClass: JwtAccessTokenCodec },
    TokenIssuerService,
    SessionOpenerService,
    LoginRejectDelay,
    { provide: LOGIN_LOCKOUT, useClass: PrismaLoginLockout },
    LoginUseCase,
    OidcLoginUseCase,
    OidcClientService,
    PrismaOidcTransactionRepository,
    OidcTransactionCodec,
    RefreshTokenUseCase,
    LogoutUseCase,
    GetSessionsUseCase,
    RevokeSessionUseCase,
    LogoutAllUseCase,
    RemoveUntrustedIdentitiesUseCase,
    LoginAuditListener,
    UserDeletedListener,
    UserCredentialsChangedListener,
    PrismaBlacklistRepository,
    PrismaLoginAuditRepository,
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
      provide: EXTERNAL_IDENTITY_REPOSITORY,
      useClass: PrismaExternalIdentityRepository,
    },
    {
      provide: LOGIN_AUDIT_REPOSITORY,
      useExisting: PrismaLoginAuditRepository,
    },
    PrismaAccountTokenRepository,
    {
      provide: ACCOUNT_TOKEN_REPOSITORY,
      useExisting: PrismaAccountTokenRepository,
    },
    AccountEmailService,
    ForgotPasswordUseCase,
    ResetPasswordUseCase,
    VerifyEmailUseCase,
    ResendEmailVerificationUseCase,
    UserCreatedListener,
    cleanableTokenRepositoriesProvider,
    AuthCleanupService,
    AuthCleanupScheduler,
  ],
  // The throttler in AppModule identifies the caller to rate limit by user
  exports: [ACCESS_TOKEN_VERIFIER],
})
export class AuthModule {}
