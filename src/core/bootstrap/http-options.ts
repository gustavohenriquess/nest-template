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
