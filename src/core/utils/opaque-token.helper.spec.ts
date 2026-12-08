import { createHash } from 'node:crypto';
import { generateOpaqueToken, hashOpaqueToken } from './opaque-token.helper';

describe('opaque-token.helper', () => {
  it('should generate a 64-char hex rawToken and its SHA-256 tokenHash', () => {
    const { rawToken, tokenHash } = generateOpaqueToken();

    expect(rawToken).toMatch(/^[a-f0-9]{64}$/);
    expect(tokenHash).toBe(createHash('sha256').update(rawToken).digest('hex'));
    expect(tokenHash).not.toBe(rawToken);
  });

  it('should support custom byteLength and generate unique tokens', () => {
    const first = generateOpaqueToken(16);
    const second = generateOpaqueToken(16);

    expect(first.rawToken).toMatch(/^[a-f0-9]{32}$/);
    expect(first.rawToken).not.toBe(second.rawToken);
    expect(first.tokenHash).not.toBe(second.tokenHash);
  });

  it('should hash an existing opaque token deterministically with SHA-256', () => {
    const token = 'sample-opaque-token';
    const expected = createHash('sha256').update(token).digest('hex');

    expect(hashOpaqueToken(token)).toBe(expected);
    expect(hashOpaqueToken(token)).toBe(hashOpaqueToken(token));
  });
});
