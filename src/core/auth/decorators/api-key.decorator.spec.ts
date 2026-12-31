import 'reflect-metadata';
import { API_KEY_ENV_KEY, ApiKey } from './api-key.decorator';
import { IS_PUBLIC_KEY } from './public.decorator';

describe('ApiKey Decorator', () => {
  class TestController {
    @ApiKey('CLEANUP_API_KEY')
    testMethod() {}
  }

  it('should compose Public and API_KEY_ENV_KEY metadata', () => {
    const handler = Object.getOwnPropertyDescriptor(
      TestController.prototype,
      'testMethod',
    )?.value as object;

    const isPublic = Reflect.getMetadata(IS_PUBLIC_KEY, handler) as boolean;
    const envKey = Reflect.getMetadata(API_KEY_ENV_KEY, handler) as string;

    expect(isPublic).toBe(true);
    expect(envKey).toBe('CLEANUP_API_KEY');
  });
});
