import { type INestApplication, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { configureApp } from './configure-app';

describe('configureApp', () => {
  it('applies trust proxy, CORS, prefix, versioning, middlewares and shutdown hooks', () => {
    const set = vi.fn();
    const config: Record<string, unknown> = {
      TRUST_PROXY: 1,
      ALLOWED_ORIGINS: 'https://app.example.com',
    };
    const app = {
      get: vi.fn((token: unknown) =>
        token === ConfigService
          ? { get: (key: string) => config[key] }
          : undefined,
      ),
      getHttpAdapter: () => ({ getInstance: () => ({ set }) }),
      enableCors: vi.fn(),
      setGlobalPrefix: vi.fn(),
      enableVersioning: vi.fn(),
      use: vi.fn(),
      enableShutdownHooks: vi.fn(),
    };

    configureApp(app as unknown as INestApplication);

    expect(set).toHaveBeenCalledWith('trust proxy', 1);
    expect(app.enableCors).toHaveBeenCalledWith(
      expect.objectContaining({
        origin: ['https://app.example.com'],
        credentials: true,
      }),
    );
    expect(app.setGlobalPrefix).toHaveBeenCalledWith('api');
    expect(app.enableVersioning).toHaveBeenCalledWith({
      type: VersioningType.URI,
      defaultVersion: '1',
    });
    // helmet, compression and cookieParser
    expect(app.use).toHaveBeenCalledTimes(3);
    expect(app.enableShutdownHooks).toHaveBeenCalledWith(undefined, {
      useProcessExit: true,
    });
  });
});
