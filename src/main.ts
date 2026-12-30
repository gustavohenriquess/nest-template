import './load-env';
import { startOtel, shutdownOtel } from './tracing';
import { NestFactory } from '@nestjs/core';
import { VersioningType } from '@nestjs/common';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import { ConfigService } from '@nestjs/config';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import {
  createExitAfterFlush,
  exitOnFatalErrors,
} from '@/core/bootstrap/exit-after-flush';
import {
  applyTrustProxy,
  corsOptions,
  listenPort,
} from '@/core/bootstrap/http-options';
import { setupSwagger } from '@/core/bootstrap/swagger';

async function bootstrap() {
  // Starts the OpenTelemetry SDK unless OTEL_ENABLED=false
  startOtel();

  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
  });
  const logger = app.get(Logger);
  exitOnFatalErrors(logger, createExitAfterFlush(app, shutdownOtel));

  // Use the injected logger for NestJS logging
  app.useLogger(logger);

  const configService = app.get(ConfigService);
  applyTrustProxy(app, configService.get('TRUST_PROXY'));
  app.enableCors(corsOptions(configService.get<string>('ALLOWED_ORIGINS')));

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

  setupSwagger(app, configService.get<string>('NODE_ENV'));

  await app.listen(listenPort(configService.get<number>('PORT')));
}
void bootstrap();
