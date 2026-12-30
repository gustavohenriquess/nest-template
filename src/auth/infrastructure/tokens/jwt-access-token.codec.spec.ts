import { JwtService } from '@nestjs/jwt';
import { JwtAccessTokenCodec } from './jwt-access-token.codec';

describe('JwtAccessTokenCodec', () => {
  const codec = new JwtAccessTokenCodec(
    new JwtService({ secret: 'codec-secret', signOptions: { expiresIn: 60 } }),
  );

  it('should sign a token that verify and decode read back', () => {
    const token = codec.sign({ sub: 'user-1', jti: 'jti-1' });

    expect(codec.verify(token)).toMatchObject({ sub: 'user-1', jti: 'jti-1' });
    expect(codec.decode<{ exp: number }>(token)?.exp).toEqual(
      expect.any(Number),
    );
  });

  it('should throw on a token signed with another secret', () => {
    const other = new JwtService({ secret: 'other-secret' }).sign({ sub: 'x' });

    expect(() => codec.verify(other)).toThrow();
  });

  it('should decode something that is not a token to null', () => {
    expect(codec.decode('not-a-token')).toBeNull();
  });
});
