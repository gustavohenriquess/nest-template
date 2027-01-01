import * as argon2 from 'argon2';
import { argon2EnvSchema } from '@/core/config/env.schema';
import { argon2Options } from '@/users/infrastructure/crypto/argon2-password-hasher';

/** A hash with the parameters the app uses, as a seeded user would have. */
export const hashPassword = (password: string): Promise<string> =>
  argon2.hash(password, argon2Options(argon2EnvSchema.parse(process.env)));
