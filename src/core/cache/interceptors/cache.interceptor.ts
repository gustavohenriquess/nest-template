import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { Observable, of } from 'rxjs';
import { mergeMap, tap } from 'rxjs/operators';
import { CacheService } from '../cache.service';
import {
  CACHE_METADATA_KEY,
  CacheMetadata,
} from '../decorators/cache.decorator';
import {
  INVALIDATE_CACHE_METADATA_KEY,
  InvalidateCacheMetadata,
} from '../decorators/invalidate-cache.decorator';

interface RequestWithCache extends Request {
  isCached?: boolean;
}

/* istanbul ignore next */
@Injectable()
export class CacheInterceptor implements NestInterceptor {
  /* istanbul ignore next */
  constructor(
    private reflector: Reflector,
    private cacheService: CacheService,
    private configService: ConfigService,
  ) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<any>> {
    const isCacheEnabled =
      this.configService.get<boolean>('CACHE_ENABLED') ?? false;

    if (!isCacheEnabled) {
      return next.handle();
    }

    const handler = context.getHandler();
    const controller = context.getClass();

    const cacheMetadata = this.reflector.get<CacheMetadata | undefined>(
      CACHE_METADATA_KEY,
      handler,
    );

    const invalidateMetadata = this.reflector.get<
      InvalidateCacheMetadata | undefined
    >(INVALIDATE_CACHE_METADATA_KEY, handler);

    if (invalidateMetadata) {
      // Invalidate before responding, so a read right after the write
      // cannot get the stale cached response
      const namespaces = invalidateMetadata.keys?.length
        ? invalidateMetadata.keys
        : [controller.name];
      return next.handle().pipe(
        mergeMap(async (response: unknown) => {
          await Promise.all(
            namespaces.map((namespace) =>
              this.cacheService.incrementNamespaceVersion(namespace),
            ),
          );
          return response;
        }),
      );
    }

    // Opt-in via @Cache() and only for HTTP GET. The key is global (method,
    // path and sorted query, never the user): cache only routes whose
    // response is the same for every caller
    const req =
      context.getType() === 'http'
        ? context.switchToHttp().getRequest<RequestWithCache>()
        : undefined;
    if (cacheMetadata && req?.method === 'GET') {
      const namespace = cacheMetadata.key || controller.name;
      const version = await this.cacheService.getNamespaceVersion(namespace);
      const query = JSON.stringify(
        Object.keys(req.query)
          .sort()
          .map((name) => [name, req.query[name]]),
      );
      const key = `${namespace}:v${version}:GET ${req.path}:${query}`;

      const defaultTtl =
        this.configService.get<number>('CACHE_DEFAULT_TTL') ?? 60;
      const ttl = cacheMetadata.ttl ?? defaultTtl;

      const cachedResponse = await this.cacheService.get(key);
      if (cachedResponse !== null) {
        req.isCached = true;
        return of(cachedResponse);
      }

      return next.handle().pipe(
        tap((response: unknown) => {
          // Not awaited: storing the response must not delay it.
          // CacheService.set catches and logs its own errors
          void this.cacheService.set(key, response, ttl);
        }),
      );
    }

    return next.handle();
  }
}
