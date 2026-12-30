import { PassThrough } from 'node:stream';
import { Test } from '@nestjs/testing';
import { LoggerModule } from 'nestjs-pino';
import {
  createExitAfterFlush,
  exitOnFatalErrors,
  pinoRootStream,
} from './exit-after-flush';

const flushPromises = () => new Promise((resolve) => setImmediate(resolve));

let exitSpy: jest.SpyInstance;

beforeEach(() => {
  // The 5 s safety timer must never fire for real: it would call the real
  // process.exit after the spy is restored
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
  exitSpy = jest
    .spyOn(process, 'exit')
    .mockImplementation(() => undefined as never);
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
  exitSpy.mockRestore();
  process.exitCode = undefined;
});

describe('createExitAfterFlush', () => {
  const calls: string[] = [];

  beforeEach(() => {
    calls.length = 0;
  });

  const app = (close = () => Promise.resolve()) => ({
    close: jest.fn(() => {
      calls.push('app.close');
      return close();
    }),
  });
  const shutdownOtel = (result = () => Promise.resolve()) =>
    jest.fn(() => {
      calls.push('shutdownOtel');
      return result();
    });

  it('closes the app, flushes telemetry, ends the log stream, then exits with 1', async () => {
    const stream = new PassThrough();
    stream.on('finish', () => {
      calls.push('logStream.end');
      stream.destroy();
    });
    stream.resume();

    createExitAfterFlush(app(), shutdownOtel(), () => stream)();
    expect(process.exitCode).toBe(1);

    await new Promise((resolve) => stream.once('close', resolve));
    await flushPromises();

    expect(calls).toEqual(['app.close', 'shutdownOtel', 'logStream.end']);
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it('still flushes and exits when closing the app or the SDK fails', async () => {
    const otel = shutdownOtel(() => Promise.reject(new Error('otel down')));

    createExitAfterFlush(
      app(() => Promise.reject(new Error('close failed'))),
      otel,
      () => undefined,
    )();
    await flushPromises();

    expect(otel).toHaveBeenCalled();
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it('runs only once when several fatal errors arrive', async () => {
    const closable = app();
    const exitAfterFlush = createExitAfterFlush(
      closable,
      shutdownOtel(),
      () => undefined,
    );

    exitAfterFlush();
    exitAfterFlush();
    await flushPromises();

    expect(closable.close).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledTimes(1);
  });

  it('forces the exit after 5 s when closing hangs', () => {
    createExitAfterFlush(
      app(() => new Promise(() => undefined)),
      shutdownOtel(),
      () => undefined,
    )();

    jest.advanceTimersByTime(4999);
    expect(exitSpy).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(exitSpy).toHaveBeenCalledWith(1);
  });
});

describe('pinoRootStream', () => {
  it('is undefined before LoggerModule builds the root logger', () => {
    // PinoLogger.root is static, so a fresh nestjs-pino keeps this test
    // independent of the one that builds the root logger
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const fresh = require('./exit-after-flush') as {
        pinoRootStream: typeof pinoRootStream;
      };
      expect(fresh.pinoRootStream()).toBeUndefined();
    });
  });

  it('is the stream the root logger writes to, which exitAfterFlush ends by default', async () => {
    const destination = new PassThrough();
    const moduleRef = await Test.createTestingModule({
      imports: [LoggerModule.forRoot({ pinoHttp: [{}, destination] })],
    }).compile();
    // nestjs-pino builds the root logger when it registers its middleware
    const nestApp = moduleRef.createNestApplication({ logger: false });
    await nestApp.init();

    expect(pinoRootStream()).toBe(destination);

    destination.on('finish', () => destination.destroy());
    createExitAfterFlush({ close: () => Promise.resolve() }, () =>
      Promise.resolve(),
    )();
    await new Promise((resolve) => destination.once('close', resolve));
    await flushPromises();

    expect(exitSpy).toHaveBeenCalledWith(1);
    await nestApp.close();
  });
});

describe('exitOnFatalErrors', () => {
  // Listeners are captured instead of registered: real ones on the Jest
  // worker would outlive the test
  const register = () => {
    const handlers = new Map<string, (...args: unknown[]) => void>();
    const onSpy = jest
      .spyOn(process, 'on')
      .mockImplementation((event, listener) => {
        handlers.set(event as string, listener);
        return process;
      });
    const logger = { error: jest.fn() };
    const exitAfterFlush = jest.fn();
    exitOnFatalErrors(logger, exitAfterFlush);
    onSpy.mockRestore();
    return { handlers, logger, exitAfterFlush };
  };

  it('logs an unhandled rejection with its reason and exits', () => {
    const { handlers, logger, exitAfterFlush } = register();

    const reason = new Error('nobody awaited me');
    handlers.get('unhandledRejection')?.(reason);

    expect(logger.error).toHaveBeenCalledWith(
      { err: reason },
      'Unhandled rejection',
      'Process',
    );
    expect(exitAfterFlush).toHaveBeenCalledTimes(1);
  });

  it('logs an uncaught exception with its origin and exits', () => {
    const { handlers, logger, exitAfterFlush } = register();

    const err = new Error('boom');
    handlers.get('uncaughtException')?.(err, 'uncaughtException');

    expect(logger.error).toHaveBeenCalledWith(
      { err, origin: 'uncaughtException' },
      'Uncaught exception',
      'Process',
    );
    expect(exitAfterFlush).toHaveBeenCalledTimes(1);
  });
});
