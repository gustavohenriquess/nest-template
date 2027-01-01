import { Prisma } from '@prisma/client';
import { ConflictError } from '@/core/errors/domain.error';
import { rethrowConflict } from './rethrow-conflict';

describe('rethrowConflict', () => {
  it('should map a unique constraint violation (P2002) to ConflictError', () => {
    const error = new Prisma.PrismaClientKnownRequestError('Unique', {
      code: 'P2002',
      clientVersion: '1',
    });
    expect(() => rethrowConflict('Taken')(error)).toThrow(
      new ConflictError('Taken'),
    );
  });

  it('should rethrow any other error as is', () => {
    const other = new Prisma.PrismaClientKnownRequestError('Missing', {
      code: 'P2025',
      clientVersion: '1',
    });
    expect(() => rethrowConflict('Taken')(other)).toThrow(other);
  });
});
