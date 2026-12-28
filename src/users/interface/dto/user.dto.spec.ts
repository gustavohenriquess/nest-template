import { CreateUserSchema, UpdateUserSchema } from './user.dto';

describe('UserDTO Schemas', () => {
  it('should fail CreateUserSchema if name is too short', () => {
    const result = CreateUserSchema.safeParse({
      name: 'A',
      email: 'test@test.com',
      password: 'password123',
    });
    expect(result.success).toBe(false);
  });

  it('should validate CreateUserSchema with defaults', () => {
    const result = CreateUserSchema.safeParse({
      name: 'John Doe',
      email: 'test@test.com',
      password: 'password123',
    });
    expect(result.success).toBe(true);
  });

  it('should accept avatarUrl and strip status in CreateUserSchema', () => {
    const result = CreateUserSchema.safeParse({
      name: 'John Doe',
      email: 'test@test.com',
      password: 'password123',
      avatarUrl: 'https://example.com/a.png',
      status: 'ACTIVE',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.avatarUrl).toBe('https://example.com/a.png');
      expect(result.data).not.toHaveProperty('status');
    }
  });

  it('should validate UpdateUserSchema with empty object', () => {
    const result = UpdateUserSchema.safeParse({});
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.status).toBeUndefined();
    }
  });

  it('should validate UpdateUserSchema with status', () => {
    const result = UpdateUserSchema.safeParse({ status: 'ACTIVE' });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.status).toBe('ACTIVE');
    }
  });

  it('should accept null avatarUrl in UpdateUserSchema to clear the avatar', () => {
    const result = UpdateUserSchema.safeParse({ avatarUrl: null });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.avatarUrl).toBeNull();
    }
  });
});
