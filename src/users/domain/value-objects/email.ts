import { ValueObject } from '@/core/entities/value-object';
import { BusinessRuleError } from '@/core/errors/domain.error';

interface EmailProps {
  value: string;
}

// Something before and after a single '@', no spaces. Looser than the
// z.email() check on the request DTOs, so every email the API accepts passes
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+$/;

/**
 * E-mails are compared case-insensitively: stored, looked up and checked for
 * uniqueness trimmed and in lower case (unique index on lower(email)).
 */
export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export class Email extends ValueObject<EmailProps> {
  static create(value: string): Email {
    const normalized = normalizeEmail(value);
    if (!EMAIL_SHAPE.test(normalized)) {
      throw new BusinessRuleError('Invalid email');
    }
    return new Email({ value: normalized });
  }

  // Rebuilds a stored email without checking it: a row saved before this
  // check, or outside the API, must still load (list, login)
  static restore(value: string): Email {
    return new Email({ value });
  }

  get value(): string {
    return this.props.value;
  }

  toString(): string {
    return this.props.value;
  }
}
