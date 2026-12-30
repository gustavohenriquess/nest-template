import { Prisma } from '@prisma/client';

// Postgres query_canceled: statement_timeout (DATABASE_STATEMENT_TIMEOUT_MS)
const QUERY_CANCELED = '57014';

// Socket errors the PG driver adapter reports as the Prisma error code, and
// the classic engine's "can't reach", "timed out" and pool timeout codes
const UNAVAILABLE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENOTFOUND',
  'P1001',
  'P1002',
  'P1008',
  'P2024',
]);

// pg and pg-pool raise these as plain Errors, outside Prisma's wrapping:
// pool wait (DATABASE_CONNECTION_TIMEOUT_MS), connect timeout, client-side
// query_timeout and a connection dropped mid-query
const UNAVAILABLE_MESSAGES = [
  'timeout exceeded when trying to connect',
  'Connection terminated due to connection timeout',
  'Connection terminated unexpectedly',
  'Query read timeout',
];

interface DriverAdapterCause {
  cause?: { code?: unknown };
}

/**
 * True when the database is down, too slow or out of connections: the
 * request may succeed if retried, so it is a 503, not a 500.
 */
export function isDatabaseUnavailable(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    const adapterError = (
      error.meta as { driverAdapterError?: DriverAdapterCause } | undefined
    )?.driverAdapterError;
    return (
      UNAVAILABLE_CODES.has(error.code) ||
      adapterError?.cause?.code === QUERY_CANCELED
    );
  }
  // Model queries surface the adapter's error unwrapped
  if (
    error.name === 'DriverAdapterError' &&
    (error as DriverAdapterCause).cause?.code === QUERY_CANCELED
  ) {
    return true;
  }
  return UNAVAILABLE_MESSAGES.includes(error.message);
}
