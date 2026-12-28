// Single source for auth token lifetimes. The JWT signer, the blacklist
// entries and the session/refresh-token expiry all derive from these.
export const ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000;
export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
// A session lives as long as its refresh token
export const SESSION_TTL_MS = REFRESH_TOKEN_TTL_MS;
