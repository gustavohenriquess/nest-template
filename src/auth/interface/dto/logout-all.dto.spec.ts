import { LogoutAllSchema } from './logout-all.dto';

describe('LogoutAllDto Schema', () => {
  it('should default exceptCurrent to false when omitted or empty object', () => {
    const empty = LogoutAllSchema.safeParse({});
    expect(empty.success).toBe(true);
    if (empty.success) {
      expect(empty.data.exceptCurrent).toBe(false);
    }

    const undef = LogoutAllSchema.safeParse(undefined);
    expect(undef.success).toBe(true);
    if (undef.success) {
      expect(undef.data.exceptCurrent).toBe(false);
    }
  });

  it('should accept boolean exceptCurrent and reject non-boolean values', () => {
    const valid = LogoutAllSchema.safeParse({ exceptCurrent: true });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.exceptCurrent).toBe(true);
    }

    const invalid = LogoutAllSchema.safeParse({ exceptCurrent: 'yes' });
    expect(invalid.success).toBe(false);
  });
});
