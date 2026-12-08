import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtStrategy } from './strategies/jwt.strategy';
import { APP_GUARD } from '@nestjs/core';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { PermissionsGuard } from './guards/permissions.guard';
import { PolicyGuard } from './guards/policy.guard';
import { ApiKeyGuard } from './guards/api-key.guard';
import { BLACKLIST_REPOSITORY } from '@/auth/domain/repositories';
import { PostgresBlacklistRepository } from '@/auth/infrastructure/persistence/postgres/postgres-blacklist.repository';

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        secret: configService.getOrThrow<string>('JWT_SECRET'),
      }),
      inject: [ConfigService],
    }),
  ],
  providers: [
    JwtStrategy,
    RolesGuard,
    PermissionsGuard,
    PolicyGuard,
    ApiKeyGuard,
    {
      provide: BLACKLIST_REPOSITORY,
      useClass: PostgresBlacklistRepository,
    },
    // By providing guards globally here, all routes are protected by default
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PolicyGuard,
    },
  ],
  exports: [
    JwtModule,
    PassportModule,
    RolesGuard,
    PermissionsGuard,
    PolicyGuard,
    ApiKeyGuard,
    BLACKLIST_REPOSITORY,
  ],
})
export class AuthModule {}
