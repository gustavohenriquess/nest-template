import { type INestApplication } from '@nestjs/common';
import { type CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';

const DEFAULT_PORT = 3000;

/**
 * CORS from ALLOWED_ORIGINS: '*' (or empty) allows any origin without
 * credentials; a comma separated list allows those origins with credentials.
 */
export function corsOptions(allowedOrigins: string | undefined): CorsOptions {
  const value = allowedOrigins || '*';
  const origin =
    value === '*' ? '*' : value.split(',').map((item) => item.trim());

  return {
    origin,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    credentials: origin !== '*',
  };
}

export function listenPort(port: number | undefined): number {
  return port ?? DEFAULT_PORT;
}

/**
 * Express 'trust proxy' from TRUST_PROXY, so req.ip (throttler tracker,
 * sessions and login_audits) is the client behind the load balancer and not
 * the proxy. False (the default) ignores X-Forwarded-For.
 */
export function applyTrustProxy(
  app: INestApplication,
  trustProxy: boolean | number | string | undefined,
): void {
  const express = app.getHttpAdapter().getInstance() as {
    set(setting: string, value: unknown): void;
  };
  express.set('trust proxy', trustProxy ?? false);
}
