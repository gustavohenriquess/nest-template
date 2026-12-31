import 'reflect-metadata';
import { CronExpression } from '@nestjs/schedule';
import { SpanStatusCode, trace } from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace';
import type { AuthCleanupService } from '@/auth/application/services/auth-cleanup.service';
import { RequestContext } from '@/core/infrastructure/context/request-context';
import { AuthCleanupScheduler } from './auth-cleanup.scheduler';

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const schedulerWith = (runCleanup: () => Promise<number>) =>
  new AuthCleanupScheduler({
    runCleanup: vi.fn(runCleanup),
  } as unknown as AuthCleanupService);

describe('AuthCleanupScheduler', () => {
  it('should run every hour', () => {
    const handler = Object.getOwnPropertyDescriptor(
      AuthCleanupScheduler.prototype,
      'handle',
    )?.value as object;

    expect(Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', handler)).toEqual({
      name: 'auth-token-cleanup',
      cronTime: CronExpression.EVERY_HOUR,
    });
  });

  it('should delegate to AuthCleanupService under a random correlation id without OTel', async () => {
    let correlationId: string | undefined;
    const scheduler = schedulerWith(() => {
      correlationId = RequestContext.correlationId;
      return Promise.resolve(1);
    });

    await scheduler.handle();

    expect(correlationId).toMatch(UUID);
  });

  // Debt 153: each run was a set of root Prisma traces, with no job span
  describe('with OTel', () => {
    const exporter = new InMemorySpanExporter();
    const sdk = new NodeSDK({
      spanProcessors: [new SimpleSpanProcessor({ exporter })],
      instrumentations: [],
      // No async resource attributes to wait for: spans export on end
      autoDetectResources: false,
    });

    beforeAll(() => sdk.start());
    afterEach(() => exporter.reset());
    afterAll(async () => {
      await sdk.shutdown();
      trace.disable();
    });

    it('should wrap the run in a job span that parents its work and names its logs', async () => {
      let correlationId: string | undefined;
      const scheduler = schedulerWith(() => {
        correlationId = RequestContext.correlationId;
        trace.getTracer('spec').startSpan('prisma:client:operation').end();
        return Promise.resolve(3);
      });

      await scheduler.handle();

      const [child, job] = exporter.getFinishedSpans();
      expect(job.name).toBe('job auth-token-cleanup');
      expect(job.attributes).toMatchObject({
        'job.deleted_count': 3,
        'correlation.id': job.spanContext().traceId,
      });
      expect(correlationId).toBe(job.spanContext().traceId);
      expect(child.parentSpanContext?.spanId).toBe(job.spanContext().spanId);
    });

    it('should mark the job span as failed and rethrow', async () => {
      const failure = new Error('db down');
      const scheduler = schedulerWith(() => Promise.reject(failure));

      await expect(scheduler.handle()).rejects.toBe(failure);

      const [job] = exporter.getFinishedSpans();
      expect(job.status.code).toBe(SpanStatusCode.ERROR);
      expect(job.events[0]).toMatchObject({
        name: 'exception',
        attributes: { 'exception.message': 'db down' },
      });
      expect(job.attributes).not.toHaveProperty('job.deleted_count');
    });
  });
});
