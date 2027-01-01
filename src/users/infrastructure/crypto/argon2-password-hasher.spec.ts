import { Argon2PasswordHasher } from './argon2-password-hasher';

describe('Argon2PasswordHasher', () => {
  const hasher = new Argon2PasswordHasher();

  it('should verify only the password that was hashed', async () => {
    const hash = await hasher.hash('password123');

    await expect(hasher.verify(hash, 'password123')).resolves.toBe(true);
    await expect(hasher.verify(hash, 'other')).resolves.toBe(false);
  });

  it.each([undefined, null, ''])('should reject a missing hash (%p)', (hash) =>
    expect(hasher.verify(hash, 'password123')).resolves.toBe(false),
  );
});
