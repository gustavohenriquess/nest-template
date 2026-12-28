export const BLACKLIST_REPOSITORY = Symbol('BLACKLIST_REPOSITORY');

// Blacklist key that revokes every access token of a session at once (the
// session's currentJti changes on each refresh, older tokens keep their jti)
export const sessionRevocationKey = (sessionId: string) => `sid:${sessionId}`;

export interface BlacklistRepository {
  // True if the jti or, when given, the whole session is revoked
  isRevoked(jti: string, sessionId?: string): Promise<boolean>;
  revoke(jti: string, expiresAt: Date): Promise<void>;
  revokeMany(entries: Array<{ jti: string; expiresAt: Date }>): Promise<void>;
}
