// Auth token lifetimes, read from AUTH_ACCESS_TOKEN_TTL and
// AUTH_REFRESH_TOKEN_TTL (src/core/config/env.schema.ts) and provided by
// AuthModule. The JWT signer, the blacklist entries, the session and
// refresh-token expiry and the auth cookies all derive from these.
export const AUTH_TOKEN_TTL = Symbol('AUTH_TOKEN_TTL');

export interface AuthTokenTtl {
  accessTokenMs: number;
  // A session lives as long as its refresh token
  refreshTokenMs: number;
}
