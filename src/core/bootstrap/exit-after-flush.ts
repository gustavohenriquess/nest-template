import { PinoLogger } from 'nestjs-pino';
import pino from 'pino';

interface ClosableApp {
  close(): Promise<void>;
}

interface FatalErrorLogger {
  error(obj: unknown, msg: string, context: string): void;
}

// Safety net if close or flush hangs; the normal shutdown uses it too
export const FORCED_EXIT_AFTER_MS = 5000;

/**
 * The stream behind the root pino logger (the transport worker), or undefined
 * before LoggerModule has built it.
 */
export function pinoRootStream(): NodeJS.WritableStream | undefined {
  const root = PinoLogger.root as unknown as
    Record<symbol, NodeJS.WritableStream | undefined> | undefined;
  return root?.[pino.symbols.streamSym];
}

/**
 * Process state is unknown after a fatal error, so close the app, flush
 * telemetry and logs, then exit with 1; the orchestrator restarts the
 * container. Only the first call does anything.
 */
export function createExitAfterFlush(
  app: ClosableApp,
  shutdownOtel: () => Promise<void>,
  logStream: () => NodeJS.WritableStream | undefined = pinoRootStream,
): () => void {
  let exiting = false;
  return () => {
    if (exiting) return;
    exiting = true;
    process.exitCode = 1;
    setTimeout(() => process.exit(1), FORCED_EXIT_AFTER_MS).unref();
    // Ending pino's transport stream closes its worker, and the OTLP transport
    // exports its batched logs on close; the SDK flushes traces and metrics
    const stream = logStream();
    void app
      .close()
      .catch(() => undefined)
      .then(() => shutdownOtel())
      .catch(() => undefined)
      .then(
        () =>
          new Promise<void>((resolve) => {
            if (!stream) return resolve();
            stream.once('close', resolve);
            stream.end();
          }),
      )
      .finally(() => process.exit(1));
  };
}

/**
 * Logs unhandled rejections and uncaught exceptions, then exits through
 * exitAfterFlush. Last logger argument is the log context.
 */
export function exitOnFatalErrors(
  logger: FatalErrorLogger,
  exitAfterFlush: () => void,
): void {
  process.on('unhandledRejection', (reason) => {
    logger.error({ err: reason }, 'Unhandled rejection', 'Process');
    exitAfterFlush();
  });

  process.on('uncaughtException', (err, origin) => {
    logger.error({ err, origin }, 'Uncaught exception', 'Process');
    exitAfterFlush();
  });
}
