import { ConfigService } from '@nestjs/config';
import { type ThrottlerStorage } from '@nestjs/throttler';
import { throttlerOptionsFactory } from './throttler.config';

describe('throttlerOptionsFactory', () => {
  // A test deletes variables CI may set; restore them for the other tests
  const originalEnv = { ...process.env };

  const storage = { increment: vi.fn() } as ThrottlerStorage;

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('builds the global and authenticated throttlers from the config', () => {
    const config = new ConfigService({
      THROTTLE_TTL: 1000,
      THROTTLE_LIMIT: 3,
      THROTTLE_LIMIT_AUTHENTICATED: 30,
    });

    expect(throttlerOptionsFactory(config, storage)).toEqual({
      storage,
      throttlers: [
        { name: 'global', ttl: 1000, limit: 3 },
        { name: 'authenticated', ttl: 1000, limit: 30 },
      ],
    });
  });

  it('falls back to 10 and 500 requests per minute', () => {
    // ConfigService falls back to process.env, which CI may populate
    delete process.env.THROTTLE_TTL;
    delete process.env.THROTTLE_LIMIT;
    delete process.env.THROTTLE_LIMIT_AUTHENTICATED;
    expect(throttlerOptionsFactory(new ConfigService({}), storage)).toEqual({
      storage,
      throttlers: [
        { name: 'global', ttl: 60000, limit: 10 },
        { name: 'authenticated', ttl: 60000, limit: 500 },
      ],
    });
  });
});
