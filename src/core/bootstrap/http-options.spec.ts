import type { INestApplication } from '@nestjs/common';
import { applyTrustProxy, corsOptions, listenPort } from './http-options';

describe('corsOptions', () => {
  it.each([['*'], [''], [undefined]])(
    'allows any origin without credentials when ALLOWED_ORIGINS is %p',
    (allowedOrigins) => {
      expect(corsOptions(allowedOrigins)).toEqual({
        origin: '*',
        methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
        credentials: false,
      });
    },
  );

  it('allows only the listed origins, trimmed, with credentials', () => {
    expect(
      corsOptions('https://app.example.com, https://admin.example.com'),
    ).toEqual({
      origin: ['https://app.example.com', 'https://admin.example.com'],
      methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
      credentials: true,
    });
  });
});

describe('listenPort', () => {
  it('uses the configured port', () => {
    expect(listenPort(8080)).toBe(8080);
  });

  it('falls back to 3000', () => {
    expect(listenPort(undefined)).toBe(3000);
  });
});

describe('applyTrustProxy', () => {
  const appWith = (set: ReturnType<typeof vi.fn>) =>
    ({
      getHttpAdapter: () => ({ getInstance: () => ({ set }) }),
    }) as unknown as INestApplication;

  it.each([[1], ['loopback, 10.0.0.0/8'], [true], [false]])(
    'sets Express trust proxy to %p',
    (value) => {
      const set = vi.fn();
      applyTrustProxy(appWith(set), value);
      expect(set).toHaveBeenCalledWith('trust proxy', value);
    },
  );

  it('keeps trust proxy off when TRUST_PROXY is not configured', () => {
    const set = vi.fn();
    applyTrustProxy(appWith(set), undefined);
    expect(set).toHaveBeenCalledWith('trust proxy', false);
  });
});
