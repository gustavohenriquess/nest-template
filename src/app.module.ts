import { Module, NestModule, MiddlewareConsumer } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_INTERCEPTOR, APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { LoggerModule } from 'nestjs-pino';
import { validate } from '@/core/config/env.schema';
import { HealthModule } from '@/health/health.module';
import { TransformInterceptor } from '@/core/interceptors/transform.interceptor';
import { GlobalExceptionFilter } from '@/core/filters/global-exception.filter';
import { CorrelationIdMiddleware } from '@/core/infrastructure/middleware/correlation-id.middleware';
import { loggerConfig } from '@/core/config/logger.config';
import { throttlerOptionsFactory } from '@/core/config/throttler.config';
import { LifecycleService } from '@/core/infrastructure/lifecycle.service';
import { ZodValidationPipe } from '@/core/pipes/zod-validation.pipe';
import { CacheModule } from '@/core/cache/cache.module';
import { RedisThrottlerStorage } from '@/core/cache/redis-throttler.storage';
import { CacheInterceptor } from '@/core/cache/interceptors/cache.interceptor';
import { CustomThrottlerGuard } from '@/core/guards/custom-throttler.guard';
import { EventsModule } from '@/core/infrastructure/events/events.module';
import { PrismaModule } from '@/core/infrastructure/persistence/prisma/prisma.module';
import { UsersModule } from '@/users/users.module';
import { AuthModule } from '@/auth/auth.module';
import { PermissionsModule } from '@/permissions/permissions.module';
import { RolesModule } from '@/roles/roles.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      validate,
      isGlobal: true,
    }),
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule, CacheModule],
      inject: [ConfigService, RedisThrottlerStorage],
      useFactory: throttlerOptionsFactory,
    }),
    LoggerModule.forRoot(loggerConfig),
    EventEmitterModule.forRoot(),
    EventsModule,
    ScheduleModule.forRoot(),
    PrismaModule,
    UsersModule,
    AuthModule,
    PermissionsModule,
    RolesModule,
    CacheModule,
    HealthModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: CustomThrottlerGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: TransformInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: CacheInterceptor,
    },
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },
    {
      provide: APP_PIPE,
      useClass: ZodValidationPipe,
    },
    LifecycleService,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(CorrelationIdMiddleware).forRoutes('*');
  }
}
