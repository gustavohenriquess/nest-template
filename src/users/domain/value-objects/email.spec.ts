import { BusinessRuleError } from '@/core/errors/domain.error';
import { Email } from './email';

describe('Email', () => {
  it.each(['test@test.com', 'a.b+tag@sub.example.org', 'admin@admin.com'])(
    'should accept %p unchanged',
    (value) => {
      expect(Email.create(value).value).toBe(value);
      expect(Email.create(value).toString()).toBe(value);
    },
  );

  it.each(['', 'no-at-sign', '@example.com', 'user@', 'a b@example.com'])(
    'should reject %p',
    (value) => {
      expect(() => Email.create(value)).toThrow(BusinessRuleError);
    },
  );

  it('should restore a stored value without checking it', () => {
    expect(Email.restore('a b@example.com').value).toBe('a b@example.com');
  });

  it('should compare by value', () => {
    expect(Email.create('a@b.c').equals(Email.create('a@b.c'))).toBe(true);
    expect(Email.create('a@b.c').equals(Email.create('x@b.c'))).toBe(false);
  });
});
