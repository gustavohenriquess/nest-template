import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { User, UserStatus } from '@/users/domain/entities/user.entity';
import {
  CreateUserSchema,
  UpdateUserSchema,
  UserResponseDto,
} from './user.dto';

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

  it('should trim and lower-case the email in CreateUserSchema and UpdateUserSchema', () => {
    const created = CreateUserSchema.parse({
      name: 'John Doe',
      email: ' Probe-Case@Example.com ',
      password: 'password123',
    });
    expect(created.email).toBe('probe-case@example.com');
    expect(UpdateUserSchema.parse({ email: 'New@Test.COM' }).email).toBe(
      'new@test.com',
    );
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

  it('should map a User to plain JSON with a string id and without the hash', () => {
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    const user = User.create(
      {
        name: 'Test',
        email: 'test@test.com',
        password: 'argon2-hash',
        status: UserStatus.ACTIVE,
        createdAt,
        updatedAt: createdAt,
      },
      new UniqueEntityId('9b2c1e1e-6a4f-4c2e-9d8e-1f2a3b4c5d6e'),
    );

    // What the response and the cache interceptor serialize
    expect(JSON.parse(JSON.stringify(new UserResponseDto(user)))).toEqual({
      id: '9b2c1e1e-6a4f-4c2e-9d8e-1f2a3b4c5d6e',
      name: 'Test',
      email: 'test@test.com',
      avatarUrl: null,
      status: 'ACTIVE',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
  });
});
