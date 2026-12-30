import { Test, type TestingModule } from '@nestjs/testing';
import { type INestApplication, VersioningType } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import cookieParser from 'cookie-parser';
import { MemoryHealthIndicator } from '@nestjs/terminus';
import { ConfigService } from '@nestjs/config';
import { AppModule } from '@/app.module';
import { BigQueryService } from '@/core/infrastructure/gcp/bigquery.service';
import { PubSubService } from '@/core/infrastructure/gcp/pubsub.service';
import { StorageService } from '@/core/infrastructure/gcp/storage.service';
import { applyTrustProxy } from '@/core/bootstrap/http-options';

export class E2EHelper {
  private app!: INestApplication;

  async bootstrap() {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      // Overriding GCP services with mocks to avoid real connections in E2E
      .overrideProvider(MemoryHealthIndicator)
      .useValue({
        checkHeap: vi.fn().mockResolvedValue({ memory_heap: { status: 'up' } }),
        checkRSS: vi.fn().mockResolvedValue({ memory_rss: { status: 'up' } }),
      })
      .overrideProvider(BigQueryService)
      .useValue({
        query: vi.fn().mockResolvedValue([]),
        createDataset: vi.fn().mockResolvedValue({}),
        insertRows: vi.fn().mockResolvedValue({}),
      })
      .overrideProvider(PubSubService)
      .useValue({
        publishMessage: vi.fn().mockResolvedValue('msg-id'),
        createTopic: vi.fn().mockResolvedValue({}),
        listenForMessages: vi.fn().mockResolvedValue({}),
      })
      .overrideProvider(StorageService)
      .useValue({
        listBuckets: vi.fn().mockResolvedValue([]),
        uploadFile: vi.fn().mockResolvedValue({}),
        downloadFile: vi.fn().mockResolvedValue(Buffer.from('')),
        deleteFile: vi.fn().mockResolvedValue({}),
      })

      .compile();

    this.app = moduleFixture.createNestApplication({ bufferLogs: true });

    // Silence logger or use a simple one for E2E
    this.app.useLogger(this.app.get(Logger));

    applyTrustProxy(this.app, this.app.get(ConfigService).get('TRUST_PROXY'));

    this.app.setGlobalPrefix('api');

    this.app.enableVersioning({
      type: VersioningType.URI,
      defaultVersion: '1',
    });

    this.app.use(cookieParser());

    await this.app.listen(0, '127.0.0.1');
    return this.app;
  }

  async teardown() {
    if (this.app) {
      await this.app.close();
    }
  }

  getApp() {
    if (!this.app) {
      throw new Error('App not bootstrapped! Call bootstrap() first.');
    }
    return this.app;
  }
}
