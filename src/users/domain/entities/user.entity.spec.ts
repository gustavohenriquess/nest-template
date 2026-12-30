import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { BusinessRuleError } from '@/core/errors/domain.error';
import { type CreateUserProps, User, UserStatus } from './user.entity';

describe('User Entity', () => {
  const props: CreateUserProps = {
    name: 'Test',
    email: 'test@test.com',
    status: UserStatus.ACTIVE,
  };

  it('should create a user instance', () => {
    const user = User.create(props, new UniqueEntityId('1'));

    expect(user.id.toString()).toBe('1');
    expect(user.name).toBe('Test');
    expect(user.email).toBe('test@test.com');
    expect(user.status).toBe(UserStatus.ACTIVE);
  });

  it('should copy only known fields from the input', () => {
    const user = User.create({ ...props, isAdmin: true } as CreateUserProps);

    expect(user.name).toBe('Test');
    expect(user).not.toHaveProperty('isAdmin');
    expect(Object.keys(user['props'])).not.toContain('isAdmin');
  });

  it('should reject an email without the user@domain shape', () => {
    expect(() => User.create({ ...props, email: 'not-an-email' })).toThrow(
      BusinessRuleError,
    );
  });

  it('should restore a stored user without checking the email', () => {
    const user = User.restore(
      { ...props, email: 'legacy user@example.com' },
      new UniqueEntityId('1'),
    );

    expect(user.email).toBe('legacy user@example.com');
  });

  it('isActive should return true if status is ACTIVE and deletedAt is null', () => {
    const user = User.create({ ...props, deletedAt: null });
    expect(user.isActive).toBe(true);
  });

  it('isActive should return false if status is not ACTIVE', () => {
    const user = User.create({ ...props, status: UserStatus.INACTIVE });
    expect(user.isActive).toBe(false);
  });

  it('isActive should return false if deletedAt is present', () => {
    const user = User.create({ ...props, deletedAt: new Date() });
    expect(user.isActive).toBe(false);
  });
});
