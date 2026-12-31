import { sign } from 'node:crypto';

const APPLE_AUDIENCE = 'https://appleid.apple.com';
// Apple accepts up to 6 months; a fresh short-lived one per token request
const CLIENT_SECRET_TTL_SECONDS = 300;

export interface AppleKey {
  teamId: string;
  clientId: string;
  keyId: string;
  privateKey: string;
}

const base64Url = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

/** Apple's client_secret: a JWT signed with ES256 by the team's .p8 key. */
export function appleClientSecret(
  { teamId, clientId, keyId, privateKey }: AppleKey,
  now = Math.floor(Date.now() / 1000),
): string {
  const unsigned = `${base64Url({ alg: 'ES256', kid: keyId })}.${base64Url({
    iss: teamId,
    sub: clientId,
    aud: APPLE_AUDIENCE,
    iat: now,
    exp: now + CLIENT_SECRET_TTL_SECONDS,
  })}`;
  // JWS wants the raw r||s signature, not the DER that Node returns by default
  const signature = sign('sha256', Buffer.from(unsigned), {
    key: privateKey,
    dsaEncoding: 'ieee-p1363',
  });
  return `${unsigned}.${signature.toString('base64url')}`;
}
