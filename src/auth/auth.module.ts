import { Global, Module } from '@nestjs/common';
import { UsersModule } from '@/users/users.module';
import { BLACKLIST_REPOSITORY } from '@/core/auth/interfaces/blacklist.repository';
import {
  CLEANABLE_TOKEN_REPOSITORIES,
  LOGIN_AUDIT_REPOSITORY,
  REFRESH_TOKEN_REPOSITORY,
  SESSION_REPOSITORY,
} from '@/auth/domain/repositories';
import { PrismaBlacklistRepository } from '@/auth/infrastructure/persistence/prisma/prisma-blacklist.repository';
import { PrismaRefreshTokenRepository } from '@/auth/infrastructure/persistence/prisma/prisma-refresh-token.repository';
import { PrismaSessionRepository } from '@/auth/infrastructure/persistence/prisma/prisma-session.repository';
import { PrismaLoginAuditRepository } from '@/auth/infrastructure/persistence/prisma/prisma-login-audit.repository';
import { AuthModule } from '@/core/auth/auth.module';
import { AuthCleanupService } from '@/auth/application/services/auth-cleanup.service';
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

@Global()
@Module({
  imports: [AuthModule, UsersModule],
  controllers: [AuthController, AuthCleanupController],
  providers: [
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
  exports: [BLACKLIST_REPOSITORY],
})
export class AuthFeatureModule {}
