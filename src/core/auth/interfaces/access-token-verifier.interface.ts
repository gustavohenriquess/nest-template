import type { Request } from 'express';
import type { UserSession } from './user-session.interface';

export const ACCESS_TOKEN_VERIFIER = Symbol('ACCESS_TOKEN_VERIFIER');

// Lets core code (e.g. the throttler) identify the caller with the same rules
// as the authentication flow, without importing the Auth module (ADR 0001)
export interface AccessTokenVerifier {
  /** Returns the session for a valid, non-revoked token, or null otherwise. */
  verify(request: Request): Promise<UserSession | null>;
}
