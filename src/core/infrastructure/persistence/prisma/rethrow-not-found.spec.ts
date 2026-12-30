import { Prisma } from '@prisma/client';
import { NotFoundError } from '@/core/errors/domain.error';
import { rethrowNotFound } from './rethrow-not-found';

const knownError = (code: string) =>
  new Prisma.PrismaClientKnownRequestError('prisma error', {
    code,
    clientVersion: 'test',
  });

describe('rethrowNotFound', () => {
  it('should turn P2025 into a NotFoundError with the given message', () => {
    expect(() =>
      rethrowNotFound('Role not found')(knownError('P2025')),
    ).toThrow(new NotFoundError('Role not found'));
  });

  it('should rethrow other Prisma errors unchanged', () => {
    const error = knownError('P2002');
    expect(() => rethrowNotFound('Role not found')(error)).toThrow(error);
  });

  it('should rethrow non-Prisma errors unchanged', () => {
    const error = new Error('db down');
    expect(() => rethrowNotFound('Role not found')(error)).toThrow(error);
  });
});
