import { NotFoundException } from '@nestjs/common';
import type { Request } from 'express';

// A login method that is off answers like a route that does not exist
export function routeNotFound(req: Request): NotFoundException {
  return new NotFoundException(`Cannot ${req.method} ${req.originalUrl}`);
}
