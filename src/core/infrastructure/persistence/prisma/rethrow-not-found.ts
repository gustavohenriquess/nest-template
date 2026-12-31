import { Prisma } from '@prisma/client';
import { NotFoundError } from '@/core/errors/domain.error';

/**
 * For `.catch()` on an update or delete by id: P2025 means the row went away
 * between the use case's read and this write (a concurrent delete), which is
 * a 404, not a 500. Any other error is rethrown as is.
 */
export function rethrowNotFound(message: string): (error: unknown) => never {
  return (error) => {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2025'
    ) {
      throw new NotFoundError(message);
    }
    throw error;
  };
}
