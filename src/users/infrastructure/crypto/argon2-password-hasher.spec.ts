import {
  Argon2PasswordHasher,
  DUMMY_PASSWORD_HASH,
} from './argon2-password-hasher';

describe('Argon2PasswordHasher', () => {
  const hasher = new Argon2PasswordHasher();
  const parameters = (hash: string) => hash.split('$').slice(0, 4);

  it('should verify only the password that was hashed', async () => {
    const hash = await hasher.hash('password123');

    await expect(hasher.verify(hash, 'password123')).resolves.toBe(true);
    await expect(hasher.verify(hash, 'other')).resolves.toBe(false);
  });

  it.each([undefined, null, ''])('should reject a missing hash (%p)', (hash) =>
    expect(hasher.verify(hash, 'password123')).resolves.toBe(false),
  );

  it('should keep the dummy hash as expensive as a real one', async () => {
    expect(parameters(DUMMY_PASSWORD_HASH)).toEqual(
      parameters(await hasher.hash('password123')),
    );
  });
});
