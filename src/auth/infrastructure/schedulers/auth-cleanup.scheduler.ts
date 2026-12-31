import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { isSpanContextValid, SpanStatusCode, trace } from '@opentelemetry/api';
import { AuthCleanupService } from '@/auth/application/services/auth-cleanup.service';
import { RequestContext } from '@/core/infrastructure/context/request-context';

const JOB_NAME = 'auth-token-cleanup';

@Injectable()
export class AuthCleanupScheduler {
  constructor(private readonly authCleanupService: AuthCleanupService) {}

  // One trace per run: the lock and every repository's queries become
  // children of this span, and the logs carry its trace id as correlation id
  @Cron(CronExpression.EVERY_HOUR, { name: JOB_NAME })
  async handle(): Promise<void> {
    await trace
      .getTracer('nest-template')
      .startActiveSpan(`job ${JOB_NAME}`, async (span) => {
        const spanContext = span.spanContext();
        // Without OTel the span is a no-op with an all-zero trace id
        const correlationId = isSpanContextValid(spanContext)
          ? spanContext.traceId
          : randomUUID();
        span.setAttribute('correlation.id', correlationId);
        try {
          const deletedCount = await RequestContext.run({ correlationId }, () =>
            this.authCleanupService.runCleanup(),
          );
          span.setAttribute('job.deleted_count', deletedCount);
        } catch (error) {
          span.recordException(error as Error);
          span.setStatus({ code: SpanStatusCode.ERROR });
          throw error;
        } finally {
          span.end();
        }
      });
  }
}
