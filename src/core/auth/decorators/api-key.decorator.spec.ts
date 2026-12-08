import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { API_KEY_ENV_KEY, ApiKey } from './api-key.decorator';
import { IS_PUBLIC_KEY } from './public.decorator';
import { ApiKeyGuard } from '../guards/api-key.guard';

describe('ApiKey Decorator', () => {
  class TestController {
    @ApiKey('CLEANUP_API_KEY')
    testMethod() {}
  }

  it('should compose Public, API_KEY_ENV_KEY metadata, and ApiKeyGuard', () => {
    const handler = Object.getOwnPropertyDescriptor(
      TestController.prototype,
      'testMethod',
    )?.value as object;

    const isPublic = Reflect.getMetadata(IS_PUBLIC_KEY, handler) as boolean;
    const envKey = Reflect.getMetadata(API_KEY_ENV_KEY, handler) as string;
    const guards = Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[];

    expect(isPublic).toBe(true);
    expect(envKey).toBe('CLEANUP_API_KEY');
    expect(guards).toContain(ApiKeyGuard);
  });
});
