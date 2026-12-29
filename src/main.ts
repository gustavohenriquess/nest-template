import './load-env';
import { startOtel, shutdownOtel } from './tracing';
import { NestFactory } from '@nestjs/core';
import { VersioningType } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import { ConfigService } from '@nestjs/config';
import { Logger, PinoLogger } from 'nestjs-pino';
import pino from 'pino';
import { AppModule } from './app.module';
import { API_KEY_SECURITY_NAME } from '@/core/auth/decorators/api-key.decorator';

async function bootstrap() {
  // Starts the OpenTelemetry SDK unless OTEL_ENABLED=false
  startOtel();

  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
  });
  const logger = app.get(Logger);
  // Process state is unknown after these errors, so log, flush and exit; the
  // orchestrator restarts the container. Last argument is the log context.
  let exiting = false;
  const exitAfterFlush = () => {
    if (exiting) return;
    exiting = true;
    process.exitCode = 1;
    // Safety net if close or flush hangs
    setTimeout(() => process.exit(1), 5000).unref();
    // Ending pino's transport stream closes its worker, and the OTLP transport
    // exports its batched logs on close; the SDK flushes traces and metrics
    const root = PinoLogger.root as unknown as
      Record<symbol, NodeJS.WritableStream | undefined> | undefined;
    const logStream = root?.[pino.symbols.streamSym];
    void app
      .close()
      .catch(() => undefined)
      .then(() => shutdownOtel())
      .catch(() => undefined)
      .then(
        () =>
          new Promise<void>((resolve) => {
            if (!logStream) return resolve();
            logStream.once('close', resolve);
            logStream.end();
          }),
      )
      .finally(() => process.exit(1));
  };

  process.on('unhandledRejection', (reason) => {
    logger.error({ err: reason }, 'Unhandled rejection', 'Process');
    exitAfterFlush();
  });

  process.on('uncaughtException', (err, origin) => {
    logger.error({ err, origin }, 'Uncaught exception', 'Process');
    exitAfterFlush();
  });

  // Use the injected logger for NestJS logging
  app.useLogger(logger);

  const configService = app.get(ConfigService);
  const allowedOriginsStr = configService.get<string>('ALLOWED_ORIGINS') || '*';
  const allowedOrigins =
    allowedOriginsStr === '*'
      ? '*'
      : allowedOriginsStr.split(',').map((origin) => origin.trim());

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
  // process.exit (not re-raising the signal) lets the pino transport worker
  // flush, so shutdown logs still reach stdout when OTel is off
  app.enableShutdownHooks(undefined, { useProcessExit: true });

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

  await app.listen(configService.get<number>('PORT') ?? 3000);
}
void bootstrap();
