import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { UsersModule } from '@/users/users.module';
import {
  CLEANABLE_TOKEN_REPOSITORIES,
  LOGIN_AUDIT_REPOSITORY,
  REFRESH_TOKEN_REPOSITORY,
} from '@/auth/domain/repositories';
import { PostgresBlacklistRepository } from '@/auth/infrastructure/persistence/postgres/postgres-blacklist.repository';
import { PostgresRefreshTokenRepository } from '@/auth/infrastructure/persistence/postgres/postgres-refresh-token.repository';
import { PostgresLoginAuditRepository } from '@/auth/infrastructure/persistence/postgres/postgres-login-audit.repository';
import { AuthModule } from '@/core/auth/auth.module';
import { AuthCleanupService } from '@/auth/application/services/auth-cleanup.service';
import { LoginAuditListener } from '@/auth/application/listeners/login-audit.listener';
import { LoginUseCase } from '@/auth/application/use-cases/login.use-case';
import { RefreshTokenUseCase } from '@/auth/application/use-cases/refresh-token.use-case';
import { LogoutUseCase } from '@/auth/application/use-cases/logout.use-case';
import { AuthController } from '@/auth/interface/controllers/auth.controller';
import { AuthCleanupController } from '@/auth/interface/controllers/auth-cleanup.controller';

@Module({
  imports: [
    AuthModule,
    UsersModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        secret: configService.getOrThrow<string>('JWT_SECRET'),
        signOptions: { expiresIn: '15m' },
      }),
      inject: [ConfigService],
    }),
  ],
  controllers: [AuthController, AuthCleanupController],
  providers: [
    LoginUseCase,
    RefreshTokenUseCase,
    LogoutUseCase,
    LoginAuditListener,
    PostgresBlacklistRepository,
    PostgresRefreshTokenRepository,
    {
      provide: REFRESH_TOKEN_REPOSITORY,
      useExisting: PostgresRefreshTokenRepository,
    },
    {
      provide: LOGIN_AUDIT_REPOSITORY,
      useClass: PostgresLoginAuditRepository,
    },
    {
      provide: CLEANABLE_TOKEN_REPOSITORIES,
      useFactory: (
        blacklistRepository: PostgresBlacklistRepository,
        refreshTokenRepository: PostgresRefreshTokenRepository,
      ) => [blacklistRepository, refreshTokenRepository],
      inject: [PostgresBlacklistRepository, PostgresRefreshTokenRepository],
    },
    AuthCleanupService,
  ],
})
export class AuthFeatureModule {}
