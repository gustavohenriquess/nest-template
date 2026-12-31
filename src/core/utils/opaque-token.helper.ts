import { createHash, randomBytes } from 'node:crypto';

export interface GeneratedOpaqueToken {
  rawToken: string;
  tokenHash: string;
}

export function hashOpaqueToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function generateOpaqueToken(byteLength = 32): GeneratedOpaqueToken {
  const rawToken = randomBytes(byteLength).toString('hex');
  return {
    rawToken,
    tokenHash: hashOpaqueToken(rawToken),
  };
}
