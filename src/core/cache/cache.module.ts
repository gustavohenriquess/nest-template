import { Global, Module } from '@nestjs/common';
import { CacheService } from './cache.service';
import { RedisThrottlerStorage } from './redis-throttler.storage';
import { DISTRIBUTED_LOCK } from '@/core/interfaces/distributed-lock.interface';

@Global()
@Module({
  providers: [
    CacheService,
    RedisThrottlerStorage,
    { provide: DISTRIBUTED_LOCK, useExisting: CacheService },
  ],
  exports: [CacheService, RedisThrottlerStorage, DISTRIBUTED_LOCK],
})
export class CacheModule {}
