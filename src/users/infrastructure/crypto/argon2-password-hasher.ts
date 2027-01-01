import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';
import type { PasswordHasher } from '@/users/domain/password-hasher';

@Injectable()
export class Argon2PasswordHasher implements PasswordHasher {
  hash(password: string): Promise<string> {
    return argon2.hash(password);
  }

  async verify(
    hash: string | null | undefined,
    password: string,
  ): Promise<boolean> {
    return hash ? argon2.verify(hash, password) : false;
  }
}
