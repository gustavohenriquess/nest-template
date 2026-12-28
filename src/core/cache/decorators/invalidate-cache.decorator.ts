import { SetMetadata } from '@nestjs/common';

export const INVALIDATE_CACHE_METADATA_KEY = 'cache_module:invalidate_cache';

export interface InvalidateCacheMetadata {
  keys: string[];
}

/**
 * Bumps the version of each cache namespace after the handler succeeds.
 * List every namespace whose cached response embeds the written data.
 * No key: the controller class name.
 */
export function InvalidateCache(...keys: string[]): MethodDecorator {
  return (
    target: object,
    propertyKey: string | symbol,
    descriptor: PropertyDescriptor,
  ) => {
    const metadata: InvalidateCacheMetadata = { keys };
    SetMetadata(INVALIDATE_CACHE_METADATA_KEY, metadata)(
      target,
      propertyKey,
      descriptor,
    );
  };
}
