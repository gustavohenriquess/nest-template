import { createRequire } from 'node:module';
import { createServer, type AddressInfo } from 'node:net';
import { join } from 'node:path';
import { trace } from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace';
import type IORedis from 'ioredis';
import { createInstrumentations } from './otel-sdk';

// Own file (own process): ioredis is patched by the instrumentations of the
// SDK running when it is first required, so no other SDK may load it first
describe('ioredis instrumentation', () => {
  const exporter = new InMemorySpanExporter();
  const sdk = new NodeSDK({
    spanProcessors: [new SimpleSpanProcessor({ exporter })],
    instrumentations: createInstrumentations(),
  });

  beforeAll(() => sdk.start());
  afterAll(() => sdk.shutdown());

  // A fake server that answers each command with a nil reply. ioredis is
  // required after the instrumentation is enabled, so it gets patched
  it('records commands under a parent span, with the command name only', async () => {
    const server = createServer((socket) =>
      socket.on('data', () => socket.write('$-1\r\n')),
    );
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const { port } = server.address() as AddressInfo;
    const require = createRequire(join(process.cwd(), 'package.json'));
    const Redis = require('ioredis') as typeof IORedis;
    // RESP2 without the handshake: one nil reply per command
    const client = new Redis({
      port,
      host: '127.0.0.1',
      protocol: 2,
      disableClientInfo: true,
      enableReadyCheck: false,
    });

    await trace
      .getTracer('otel-ioredis-spec')
      .startActiveSpan('cache lookup', async (parent) => {
        await client.get('cache:users?search=admin@admin.com');
        parent.end();
      });
    // No parent: skipped, so requests and jobs are the only Redis traces
    await client.get('orphan');
    client.disconnect();
    server.close();

    const spans = exporter.getFinishedSpans();
    const get = spans.find((span) => span.name === 'get');
    const parent = spans.find((span) => span.name === 'cache lookup');
    expect(spans).toHaveLength(2);
    expect(get?.parentSpanContext?.spanId).toBe(parent?.spanContext().spanId);
    expect(get?.attributes['db.query.text']).toBe('get');
    expect(JSON.stringify(get?.attributes)).not.toContain('admin');
  });
});
