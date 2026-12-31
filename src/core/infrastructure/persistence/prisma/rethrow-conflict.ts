import { Prisma } from '@prisma/client';
import { ConflictError } from '@/core/errors/domain.error';

/**
 * For `.catch()` on a create: P2002 means a unique constraint already holds
 * the value (often a concurrent request won the insert), a ConflictError the
 * use case can handle. Any other error is rethrown as is.
 */
export function rethrowConflict(message: string): (error: unknown) => never {
  return (error) => {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictError(message);
    }
    throw error;
  };
}
