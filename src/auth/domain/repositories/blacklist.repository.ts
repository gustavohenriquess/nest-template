export const BLACKLIST_REPOSITORY = Symbol('BLACKLIST_REPOSITORY');

export interface BlacklistRepository {
  isRevoked(jti: string): Promise<boolean>;
  revoke(jti: string, expiresAt: Date): Promise<void>;
  revokeMany(entries: Array<{ jti: string; expiresAt: Date }>): Promise<void>;
}
