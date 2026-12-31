import { createHash } from 'node:crypto';
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { from, lastValueFrom, Observable, of } from 'rxjs';
import { mergeMap } from 'rxjs/operators';
import { CacheService } from '@/core/cache/cache.service';
import {
  CACHE_METADATA_KEY,
  CacheMetadata,
} from '@/core/cache/decorators/cache.decorator';
import {
  INVALIDATE_CACHE_METADATA_KEY,
  InvalidateCacheMetadata,
} from '@/core/cache/decorators/invalidate-cache.decorator';

interface RequestWithCache extends Request {
  isCached?: boolean;
}

// Cross-instance single-flight on a miss: one instance runs the handler under
// lock:<key>, the others poll the key. Past the wait, or on a Redis error,
// they go to the handler themselves (fail-open)
const LOCK_TTL_MS = 5000;
const LOCK_WAIT_MS = 3000;
const LOCK_POLL_MS = 50;

@Injectable()
export class CacheInterceptor implements NestInterceptor {
  constructor(
    private reflector: Reflector,
    private cacheService: CacheService,
    private configService: ConfigService,
  ) {}

  // In-process single-flight: concurrent misses on the same key share one run
  private readonly inFlight = new Map<string, Promise<unknown>>();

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
      // Unknown version: skip the cache (no read, write or lock), since the
      // v0 key could serve data from before an @InvalidateCache
      if (version === null) {
        return next.handle();
      }
      const query = JSON.stringify(
        Object.keys(req.query)
          .sort()
          .map((name) => [name, req.query[name]]),
      );
      // Hashed like the throttler keys: the raw query (a search by e-mail)
      // would show in MONITOR, SLOWLOG, SCAN and the ioredis spans
      const queryHash = createHash('sha256').update(query).digest('hex');
      const key = `${namespace}:v${version}:GET ${req.path}:${queryHash}`;

      const defaultTtl =
        this.configService.get<number>('CACHE_DEFAULT_TTL') ?? 60;
      const ttl = cacheMetadata.ttl ?? defaultTtl;

      const cachedResponse = await this.cacheService.get(key);
      if (cachedResponse !== null) {
        req.isCached = true;
        return of(cachedResponse);
      }

      let pending = this.inFlight.get(key);
      if (!pending) {
        pending = this.load(key, ttl, next);
        this.inFlight.set(key, pending);
      }
      return from(pending);
    }

    return next.handle();
  }

  // Runs the handler once per key across instances and stores the response.
  // A failure reaches every waiting caller, is not cached, and the next
  // request tries again
  private async load(
    key: string,
    ttl: number,
    next: CallHandler,
  ): Promise<unknown> {
    const lockKey = `lock:${key}`;
    try {
      const token = await this.cacheService.acquireLock(lockKey, LOCK_TTL_MS);
      if (token === false) {
        const cached = await this.cacheService.waitFor(
          key,
          LOCK_WAIT_MS,
          LOCK_POLL_MS,
        );
        if (cached !== null) return cached;
      }
      const release = async () => {
        if (token) await this.cacheService.releaseLock(lockKey, token);
      };

      let response: unknown;
      try {
        response = await lastValueFrom(next.handle());
      } catch (error) {
        void release();
        throw error;
      }
      // Not awaited: storing the response must not delay it. The lock is
      // released after the write, so waiting instances find the value.
      // CacheService catches and logs its own errors
      void this.cacheService.set(key, response, ttl).then(release);
      return response;
    } finally {
      this.inFlight.delete(key);
    }
  }
}
