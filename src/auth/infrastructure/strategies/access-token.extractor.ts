import { ExtractJwt } from 'passport-jwt';
import type { Request } from 'express';

// The access token comes from the accessToken cookie or the Bearer header
export const extractAccessToken = ExtractJwt.fromExtractors([
  (request: Request) =>
    (request?.cookies as Record<string, string> | undefined)?.accessToken ??
    null,
  ExtractJwt.fromAuthHeaderAsBearerToken(),
]);
