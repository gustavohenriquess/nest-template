import {
  AccountEmailSchema,
  ResetPasswordSchema,
  VerifyEmailSchema,
} from './account-recovery.dto';

const TOKEN = 'ab'.repeat(32);

describe('account recovery DTOs', () => {
  it('should trim and lower-case the e-mail', () => {
    expect(AccountEmailSchema.parse({ email: ' John@Example.com ' })).toEqual({
      email: 'john@example.com',
    });
  });

  it.each(['', '   ', `${'a'.repeat(250)}@x.com`])(
    'should reject the e-mail %p',
    (email) => {
      expect(AccountEmailSchema.safeParse({ email }).success).toBe(false);
    },
  );

  it('should accept a 64-hex token and any password string', () => {
    expect(
      ResetPasswordSchema.safeParse({ token: TOKEN, password: 'NewPass1' })
        .success,
    ).toBe(true);
    expect(VerifyEmailSchema.safeParse({ token: TOKEN }).success).toBe(true);
  });

  it.each(['short', TOKEN.toUpperCase(), `${TOKEN}0`])(
    'should reject the token %p as invalid or expired',
    (token) => {
      const result = VerifyEmailSchema.safeParse({ token });
      expect(result.success).toBe(false);
      expect(result.error?.issues[0].message).toBe('Invalid or expired token');
    },
  );

  it('should leave the password length to PasswordPolicy but require a string', () => {
    expect(
      ResetPasswordSchema.safeParse({ token: TOKEN, password: '' }).success,
    ).toBe(true);
    expect(ResetPasswordSchema.safeParse({ token: TOKEN }).success).toBe(false);
  });
});
