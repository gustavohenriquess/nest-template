import { setTimeout as sleep } from 'node:timers/promises';
import { HostMetrics } from '@opentelemetry/host-metrics';
import { RuntimeNodeInstrumentation } from '@opentelemetry/instrumentation-runtime-node';
import { MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';
import {
  createInstrumentations,
  HOST_METRICS_NAME,
  metricViews,
} from './otel-sdk';

class CollectingReader extends MetricReader {
  protected async onShutdown(): Promise<void> {}
  protected async onForceFlush(): Promise<void> {}
}

// Debt 155: no Node runtime metrics, and system.* per CPU and device
describe('metrics', () => {
  const reader = new CollectingReader();
  const meterProvider = new MeterProvider({
    views: metricViews,
    readers: [reader],
  });
  const runtime = createInstrumentations().find(
    (instrumentation) => instrumentation instanceof RuntimeNodeInstrumentation,
  )!;

  afterAll(async () => {
    runtime.disable();
    await meterProvider.shutdown();
  });

  it('exports the Node runtime and process metrics, without system.*', async () => {
    runtime.setMeterProvider(meterProvider);
    new HostMetrics({ meterProvider, name: HOST_METRICS_NAME }).start();
    // The event loop delay is reported after 5 samples, one per 10 ms
    await sleep(150);

    const { resourceMetrics } = await reader.collect();
    const names = resourceMetrics.scopeMetrics.flatMap((scope) =>
      scope.metrics.map((metric) => metric.descriptor.name),
    );

    expect(names).toEqual(
      expect.arrayContaining([
        'nodejs.eventloop.delay.p99',
        'nodejs.eventloop.utilization',
        'v8js.memory.heap.used',
        'process.cpu.time',
        'process.memory.usage',
      ]),
    );
    expect(names.filter((name) => name.startsWith('system.'))).toEqual([]);
  });
});
