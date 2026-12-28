import { ApplicationConfig } from '@nestjs/core';
import { E2EHelper } from './utils/e2e-helper';

describe('Global guard order (e2e)', () => {
  const helper = new E2EHelper();

  beforeAll(() => helper.bootstrap());
  afterAll(() => helper.teardown());

  it('should run throttler, authentication, authorization, then API key', () => {
    const { config } = helper.getApp() as unknown as {
      config: ApplicationConfig;
    };

    expect(
      config.getGlobalGuards().map((guard) => guard.constructor.name),
    ).toEqual([
      'CustomThrottlerGuard',
      'JwtAuthGuard',
      'PolicyGuard',
      'ApiKeyGuard',
    ]);
  });
});
