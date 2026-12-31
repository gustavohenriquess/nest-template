import { generateKeyPairSync, verify } from 'node:crypto';
import { appleClientSecret } from './apple-client-secret';

describe('appleClientSecret', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', {
    namedCurve: 'P-256',
  });
  const key = {
    teamId: 'TEAM123',
    clientId: 'com.acme.web',
    keyId: 'KEY123',
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };

  it('should sign an ES256 JWT with the team, client and key ids', () => {
    const [header, payload, signature] = appleClientSecret(key, 1000).split(
      '.',
    );

    expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toEqual({
      alg: 'ES256',
      kid: 'KEY123',
    });
    expect(JSON.parse(Buffer.from(payload, 'base64url').toString())).toEqual({
      iss: 'TEAM123',
      sub: 'com.acme.web',
      aud: 'https://appleid.apple.com',
      iat: 1000,
      exp: 1300,
    });
    expect(
      verify(
        'sha256',
        Buffer.from(`${header}.${payload}`),
        { key: publicKey, dsaEncoding: 'ieee-p1363' },
        Buffer.from(signature, 'base64url'),
      ),
    ).toBe(true);
  });

  it('should default iat to now', () => {
    const payload = appleClientSecret(key).split('.')[1];
    const { iat } = JSON.parse(
      Buffer.from(payload, 'base64url').toString(),
    ) as { iat: number };
    expect(Math.abs(iat - Date.now() / 1000)).toBeLessThan(5);
  });
});
