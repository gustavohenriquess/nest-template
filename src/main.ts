import './load-env';
import { startOtel, shutdownOtel } from './tracing';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import {
  createExitAfterFlush,
  exitOnFatalErrors,
} from '@/core/bootstrap/exit-after-flush';
import { configureApp } from '@/core/bootstrap/configure-app';
import { listenPort } from '@/core/bootstrap/http-options';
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

  configureApp(app);

  const configService = app.get(ConfigService);
  setupSwagger(app, configService.get<string>('NODE_ENV'));

  await app.listen(listenPort(configService.get<number>('PORT')));
}
void bootstrap();
