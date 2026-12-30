import { Prisma } from '@prisma/client';
import { isDatabaseUnavailable } from './database-unavailable';

const known = (code: string, meta?: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError('prisma error', {
    code,
    clientVersion: 'test',
    meta,
  });

// What @prisma/adapter-pg throws for model queries
const adapterError = (code: string) =>
  Object.assign(new Error('canceling statement due to statement timeout'), {
    name: 'DriverAdapterError',
    cause: { kind: 'postgres', code },
  });

describe('isDatabaseUnavailable', () => {
  it.each([
    'timeout exceeded when trying to connect',
    'Connection terminated due to connection timeout',
    'Connection terminated unexpectedly',
    'Query read timeout',
  ])('should treat the pg error %p as unavailable', (message) => {
    expect(isDatabaseUnavailable(new Error(message))).toBe(true);
  });

  it.each(['ECONNREFUSED', 'ETIMEDOUT', 'P1001', 'P2024'])(
    'should treat the Prisma code %p as unavailable',
    (code) => {
      expect(isDatabaseUnavailable(known(code))).toBe(true);
    },
  );

  it('should treat a statement timeout in a raw query (P2010 57014) as unavailable', () => {
    expect(
      isDatabaseUnavailable(
        known('P2010', {
          driverAdapterError: { cause: { code: '57014' } },
        }),
      ),
    ).toBe(true);
  });

  it('should treat a statement timeout in a model query as unavailable', () => {
    expect(isDatabaseUnavailable(adapterError('57014'))).toBe(true);
  });

  it('should keep other errors as they are', () => {
    expect(isDatabaseUnavailable(known('P2002'))).toBe(false);
    expect(
      isDatabaseUnavailable(
        known('P2010', { driverAdapterError: { cause: { code: '42601' } } }),
      ),
    ).toBe(false);
    expect(isDatabaseUnavailable(adapterError('23503'))).toBe(false);
    expect(isDatabaseUnavailable(new Error('boom'))).toBe(false);
    expect(
      isDatabaseUnavailable('timeout exceeded when trying to connect'),
    ).toBe(false);
  });
});
