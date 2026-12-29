import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';
import type { PasswordHasher } from '@/users/domain/password-hasher';

// Hash of a discarded random value, using the same argon2 parameters as real ones
export const DUMMY_PASSWORD_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$xQmwinnDRrqTWZNN3HbjSA$reddtWgByLTJ2x6AltWpwYNBxzOGifY03TnCPB2KvLg';

@Injectable()
export class Argon2PasswordHasher implements PasswordHasher {
  hash(password: string): Promise<string> {
    return argon2.hash(password);
  }

  async verify(
    hash: string | null | undefined,
    password: string,
  ): Promise<boolean> {
    const isValid = await argon2.verify(hash || DUMMY_PASSWORD_HASH, password);
    return Boolean(hash) && isValid;
  }
}
