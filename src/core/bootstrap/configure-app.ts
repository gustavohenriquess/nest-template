import { type INestApplication, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import { applyTrustProxy, corsOptions } from './http-options';

/**
 * The HTTP pipeline shared by main.ts and the e2e helper, so the e2e suites
 * run behind the same CORS, prefix, versioning and middlewares as production.
 */
export function configureApp(app: INestApplication): void {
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
}
