import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { UsersModule } from '@/users/users.module';
import { CLEANABLE_TOKEN_REPOSITORIES } from '@/auth/domain/repositories';
import { PostgresBlacklistRepository } from '@/auth/infrastructure/persistence/postgres/postgres-blacklist.repository';
import { PostgresRefreshTokenRepository } from '@/auth/infrastructure/persistence/postgres/postgres-refresh-token.repository';
import { AuthModule } from '@/core/auth/auth.module';
import { AuthCleanupService } from '@/auth/application/services/auth-cleanup.service';
import { LoginUseCase } from '@/auth/application/use-cases/login.use-case';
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
        signOptions: { expiresIn: '1d' },
      }),
      inject: [ConfigService],
    }),
  ],
  controllers: [AuthController, AuthCleanupController],
  providers: [
    LoginUseCase,
    PostgresBlacklistRepository,
    PostgresRefreshTokenRepository,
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
