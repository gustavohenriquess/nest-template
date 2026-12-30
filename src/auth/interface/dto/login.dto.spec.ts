import { LoginSchema } from './login.dto';

describe('LoginDto Schema', () => {
  it('should validate a correct payload', () => {
    const payload = {
      email: 'test@example.com',
      password: 'password123',
    };

    const result = LoginSchema.safeParse(payload);
    expect(result.success).toBe(true);
  });

  it('should accept and trim an email outside the z.email() format', () => {
    const result = LoginSchema.safeParse({
      email: '  legacy@localhost  ',
      password: 'password123',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.email).toBe('legacy@localhost');
    }
  });

  it('should lower-case the email, as it is stored', () => {
    const result = LoginSchema.parse({
      email: ' Probe-Case@Example.com',
      password: 'password123',
    });
    expect(result.email).toBe('probe-case@example.com');
  });

  it('should fail if email is blank', () => {
    const result = LoginSchema.safeParse({
      email: '   ',
      password: 'password123',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toBe('Email is required');
    }
  });

  it('should fail if password is empty', () => {
    const payload = {
      email: 'test@example.com',
      password: '',
    };

    const result = LoginSchema.safeParse(payload);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toBe('Password is required');
    }
  });

  it('should fail if fields are missing', () => {
    const payload = {};

    const result = LoginSchema.safeParse(payload);
    expect(result.success).toBe(false);
    if (!result.success) {
      const messages = result.error.issues.map((i) => i.message);
      // Zod standard required error is "Required" or similar, we just verify it failed
      expect(messages.length).toBeGreaterThan(0);
    }
  });

  it('should trim valid deviceName and reject empty or overlong values', () => {
    const valid = LoginSchema.safeParse({
      email: 'test@example.com',
      password: 'password123',
      deviceName: '  MacBook Pro  ',
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.deviceName).toBe('MacBook Pro');
    }

    expect(
      LoginSchema.safeParse({
        email: 'test@example.com',
        password: 'password123',
        deviceName: '   ',
      }).success,
    ).toBe(false);

    expect(
      LoginSchema.safeParse({
        email: 'test@example.com',
        password: 'password123',
        deviceName: 'a'.repeat(101),
      }).success,
    ).toBe(false);
  });
});
