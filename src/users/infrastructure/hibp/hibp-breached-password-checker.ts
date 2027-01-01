import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { BreachedPasswordChecker } from '@/users/domain/breached-password-checker';

const RANGE_URL = 'https://api.pwnedpasswords.com/range/';
const PREFIX_LENGTH = 5;

/**
 * Have I Been Pwned range API (k-anonymity): only the first 5 hex chars of
 * the SHA-1 are sent; the suffix is compared here. Add-Padding hides the real
 * size of the answer. Padding lines have a count of 0.
 */
@Injectable()
export class HibpBreachedPasswordChecker implements BreachedPasswordChecker {
  constructor(private readonly configService: ConfigService) {}

  async isBreached(password: string): Promise<boolean> {
    const sha1 = createHash('sha1')
      .update(password)
      .digest('hex')
      .toUpperCase();
    const prefix = sha1.slice(0, PREFIX_LENGTH);
    const suffix = sha1.slice(PREFIX_LENGTH);

    const response = await fetch(`${RANGE_URL}${prefix}`, {
      headers: { 'Add-Padding': 'true', 'User-Agent': 'nest-template' },
      signal: AbortSignal.timeout(
        this.configService.getOrThrow<number>(
          'PASSWORD_BREACH_CHECK_TIMEOUT_MS',
        ),
      ),
    });
    if (!response.ok) {
      throw new Error(`Pwned Passwords answered ${response.status}`);
    }

    for (const line of (await response.text()).split('\n')) {
      const [hashSuffix, count] = line.trim().split(':');
      if (hashSuffix === suffix) {
        return Number(count) > 0;
      }
    }
    return false;
  }
}
