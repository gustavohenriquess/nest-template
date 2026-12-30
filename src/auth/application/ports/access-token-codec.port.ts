export const ACCESS_TOKEN_CODEC = Symbol('ACCESS_TOKEN_CODEC');

// Signs and reads access tokens, so the application layer does not depend on
// the JWT library
export interface AccessTokenCodec {
  sign(payload: Record<string, unknown>): string;
  /** The payload of a valid token; throws on a bad signature or an expired token. */
  verify<T extends object = Record<string, unknown>>(token: string): T;
  /** The payload without checking the signature, or null when it is not a token. */
  decode<T = Record<string, unknown>>(token: string): T | null;
}
