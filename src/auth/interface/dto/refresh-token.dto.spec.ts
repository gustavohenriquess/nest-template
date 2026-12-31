import { RefreshTokenDto, RefreshTokenSchema } from './refresh-token.dto';

describe('RefreshTokenDto', () => {
  it('should validate a payload with refreshToken', () => {
    const parsed = RefreshTokenSchema.parse({ refreshToken: 'opaque-token' });
    expect(parsed).toEqual({ refreshToken: 'opaque-token' });
  });

  it('should allow an empty object when refreshToken comes from cookies', () => {
    const parsed = RefreshTokenSchema.parse({});
    expect(parsed).toEqual({});
  });

  it('should default undefined body to an empty object for cookie-only requests', () => {
    const parsed = RefreshTokenSchema.parse(undefined);
    expect(parsed).toEqual({});
  });

  it('should reject an empty string refreshToken', () => {
    expect(() => RefreshTokenSchema.parse({ refreshToken: '' })).toThrow();
  });

  it('should instantiate RefreshTokenDto', () => {
    const dto = new RefreshTokenDto();
    dto.refreshToken = 'token-123';
    expect(dto.refreshToken).toBe('token-123');
  });
});
