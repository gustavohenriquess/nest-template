import type { UserSession } from '@/core/auth/interfaces/user-session.interface';

// Per-request memo of the JwtStrategy.validate outcome, so the blacklist is
// queried once per request even though both the throttler and JwtAuthGuard
// need the caller. Keyed by a Symbol on the request object: nothing the
// client sends (headers, body, query, cookies) can set it, and it dies with
// the request. Only definitive outcomes are stored: a valid session or the
// rejection of a revoked/invalid payload. Infrastructure errors are not.
const VERIFIED_ACCESS_TOKEN = Symbol('auth.verifiedAccessToken');

export type VerifiedAccessToken =
  { session: UserSession } | { rejection: Error };

type RequestWithVerification = {
  [VERIFIED_ACCESS_TOKEN]?: VerifiedAccessToken;
};

export function getVerifiedAccessToken(
  request: object,
): VerifiedAccessToken | undefined {
  return (request as RequestWithVerification)[VERIFIED_ACCESS_TOKEN];
}

export function setVerifiedAccessToken(
  request: object,
  outcome: VerifiedAccessToken,
): void {
  (request as RequestWithVerification)[VERIFIED_ACCESS_TOKEN] = outcome;
}
