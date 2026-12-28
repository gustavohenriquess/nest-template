import { otelSDK, startHostMetrics } from './tracing';
import { NestFactory } from '@nestjs/core';
import { VersioningType } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import { ConfigService } from '@nestjs/config';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { API_KEY_SECURITY_NAME } from './core/auth/decorators/api-key.decorator';

async function bootstrap() {
  // Start the OpenTelemetry SDK
  otelSDK.start();
  startHostMetrics();

  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
  });
  const logger = app.get(Logger);
  // Process state is unknown after these errors, so log and exit; the
  // orchestrator restarts the container. Last argument is the log context.
  process.on('unhandledRejection', (reason) => {
    logger.error({ err: reason }, 'Unhandled rejection', 'Process');
    process.exit(1);
  });

  process.on('uncaughtException', (err, origin) => {
    logger.error({ err, origin }, 'Uncaught exception', 'Process');
    process.exit(1);
  });

  // Use the injected logger for NestJS logging
  app.useLogger(logger);

  const configService = app.get(ConfigService);
  const allowedOriginsStr = configService.get<string>('ALLOWED_ORIGINS') || '*';
  const allowedOrigins =
    allowedOriginsStr === '*'
      ? '*'
      : allowedOriginsStr.split(',').map((o) => o.trim());

  app.enableCors({
    origin: allowedOrigins,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    credentials: allowedOrigins !== '*',
  });

  app.setGlobalPrefix('api');

  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });

  app.use(helmet());
  app.use(compression());
  app.use(cookieParser());
  app.enableShutdownHooks();

  const config = new DocumentBuilder()
    .setTitle('NestJS Enterprise Template')
    .setDescription(
      'API documentation for the enterprise-ready NestJS template.',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .addCookieAuth('accessToken')
    .addApiKey(
      { type: 'apiKey', name: 'x-api-key', in: 'header' },
      API_KEY_SECURITY_NAME,
    )
    .addTag('Health', 'System health and integration monitoring')
    .build();

  // Swagger exposes every route and contract, so it stays off in production
  if (configService.get<string>('NODE_ENV') !== 'production') {
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('docs', app, document, {
      swaggerOptions: {
        persistAuthorization: true,
      },
    });
  }

  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
