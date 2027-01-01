import type { Mocked } from 'vitest';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import {
  type CreateUserProps,
  User as UserEntity,
  UserStatus as UserStatusEnum,
} from '@/users/domain/entities/user.entity';
/* eslint-disable @typescript-eslint/unbound-method */
import type { UserRepository } from '@/users/domain/repositories/user.repository';
import type { PasswordHasher } from '@/users/domain/password-hasher';
import { type PinoLogger } from 'nestjs-pino';
import type { PasswordPolicy } from '@/users/application/services/password-policy';
import { UpdateUserUseCase } from './update-user.use-case';
import type { EventPublisher } from '@/core/events/event-publisher.port';
import { UserCredentialsChangedEvent } from '@/users/domain/events/user-credentials-changed.event';
import {
  BusinessRuleError,
  ConflictError,
  NotFoundError,
} from '@/core/errors/domain.error';

// A User with defaults for the fields a test does not care about
const testUser = ({
  id = 'user-1',
  ...props
}: Partial<CreateUserProps> & { id?: string } = {}) =>
  UserEntity.create(
    {
      name: 'Test',
      email: 'test@test.com',
      status: UserStatusEnum.ACTIVE,
      ...props,
    },
    new UniqueEntityId(id),
  );

describe('UpdateUserUseCase', () => {
  let useCase: UpdateUserUseCase;
  let userRepository: Mocked<UserRepository>;
  let passwordHasher: Mocked<PasswordHasher>;
  let eventPublisher: Mocked<EventPublisher>;
  let passwordPolicy: Mocked<Pick<PasswordPolicy, 'assertAcceptable'>>;
  let logger: Mocked<Pick<PinoLogger, 'info' | 'error'>>;

  beforeEach(() => {
    userRepository = {
      create: vi.fn(),
      createWithExternalIdentity: vi.fn(),
      findAll: vi.fn(),
      findById: vi.fn(),
      findWithRolesAndPermissions: vi.fn(),
      findActiveByRoleOrEmail: vi.fn(),
      existsByEmail: vi.fn(),
      markEmailVerified: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      replacePasswordHash: vi.fn(),
    };
    passwordHasher = {
      hash: vi.fn().mockResolvedValue('hashed_password'),
      verify: vi.fn(),
      needsRehash: vi.fn(),
      runInQueue: vi.fn(),
    };
    logger = {
      info: vi.fn(),
      error: vi.fn(),
    };
    eventPublisher = { publish: vi.fn().mockResolvedValue(undefined) };
    passwordPolicy = { assertAcceptable: vi.fn().mockResolvedValue(undefined) };
    useCase = new UpdateUserUseCase(
      userRepository,
      passwordHasher,
      eventPublisher,
      passwordPolicy as unknown as PasswordPolicy,
      logger as unknown as PinoLogger,
    );
  });

  it('should send an empty password to the policy instead of ignoring it', async () => {
    userRepository.findById.mockResolvedValue(testUser({ id: '1' }));
    passwordPolicy.assertAcceptable.mockRejectedValue(
      new BusinessRuleError('Password must be at least 8 characters'),
    );

    await expect(useCase.execute('1', { password: '' })).rejects.toThrow(
      BusinessRuleError,
    );
    expect(passwordPolicy.assertAcceptable).toHaveBeenCalledWith(
      '',
      expect.anything(),
    );
    expect(userRepository.update).not.toHaveBeenCalled();
  });

  it.each([
    [
      'the stored email and name',
      {},
      { email: 'old@test.com', name: 'Old Name' },
    ],
    [
      'the new email and name of the same update',
      { email: 'New@Test.com', name: 'New Name' },
      { email: 'new@test.com', name: 'New Name' },
    ],
  ])(
    'should check a new password against %s, before hashing',
    async (_label, changes, context) => {
      userRepository.findById.mockResolvedValue(
        testUser({ id: '1', email: 'old@test.com', name: 'Old Name' }),
      );
      userRepository.existsByEmail.mockResolvedValue(false);
      passwordPolicy.assertAcceptable.mockRejectedValue(
        new BusinessRuleError('Password must not match your email or name'),
      );

      await expect(
        useCase.execute('1', { ...changes, password: 'p' }),
      ).rejects.toThrow(BusinessRuleError);
      expect(passwordPolicy.assertAcceptable).toHaveBeenCalledWith(
        'p',
        context,
      );
      expect(passwordHasher.hash).not.toHaveBeenCalled();
      expect(userRepository.update).not.toHaveBeenCalled();
    },
  );

  it('should throw NotFoundError if user not found', async () => {
    userRepository.findById.mockResolvedValue(null);

    await expect(useCase.execute('1', {})).rejects.toThrow(NotFoundError);
  });

  it('should throw ConflictError if email is already in use by another user', async () => {
    userRepository.findById.mockResolvedValue(
      testUser({ id: '1', email: 'old@test.com' }),
    );
    userRepository.existsByEmail.mockResolvedValue(true);

    await expect(
      useCase.execute('1', { email: 'new@test.com' }),
    ).rejects.toThrow(ConflictError);
  });

  it('should reject a new email without the user@domain shape', async () => {
    userRepository.findById.mockResolvedValue(testUser());

    await expect(
      useCase.execute('user-1', { email: 'not an email' }),
    ).rejects.toThrow(BusinessRuleError);
    expect(userRepository.update).not.toHaveBeenCalled();
  });

  it('should keep a stored email the create check would reject', async () => {
    const legacy = UserEntity.restore(
      {
        name: 'Test',
        email: 'legacy user@example.com',
        status: UserStatusEnum.ACTIVE,
      },
      new UniqueEntityId('user-1'),
    );
    userRepository.findById.mockResolvedValue(legacy);
    userRepository.update.mockResolvedValue(legacy);

    await useCase.execute('user-1', { name: 'New name' });

    expect(userRepository.update).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ email: 'legacy user@example.com' }),
    );
  });

  it('should update user successfully', async () => {
    const userData = {
      id: '1',
      email: 'old@test.com',
      password: 'old',
      name: 'Old',
    };
    const user = testUser(userData);
    userRepository.findById.mockResolvedValue(user);
    userRepository.update.mockResolvedValue(
      testUser({ ...userData, name: 'New' }),
    );

    const result = await useCase.execute('1', { name: 'New' });

    expect(result.name).toBe('New');
    expect(passwordHasher.hash).not.toHaveBeenCalled();
    expect(userRepository.update).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({ password: undefined }),
    );
    expect(logger.info).toHaveBeenCalled();
  });

  it('should hash password if provided', async () => {
    const userData = {
      id: '1',
      email: 'old@test.com',
      password: 'old',
      name: 'Old',
    };
    const user = testUser(userData);
    userRepository.findById.mockResolvedValue(user);
    userRepository.update.mockResolvedValue(
      testUser({ ...userData, name: 'New' }),
    );

    await useCase.execute('1', { password: 'newpassword' });

    expect(passwordHasher.hash).toHaveBeenCalledWith('newpassword');
    expect(userRepository.update).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({ password: 'hashed_password' }),
    );
    expect(logger.info).toHaveBeenCalledWith(
      { userId: '1', updatedFields: ['password'] },
      'Updating user with ID: 1',
    );
  });

  describe('session revocation', () => {
    beforeEach(() => {
      const user = testUser({ id: '1' });
      userRepository.findById.mockResolvedValue(user);
      userRepository.update.mockResolvedValue(user);
    });

    // passwordSet: the auth side also unlinks the untrusted identities
    it.each([
      ['the password changes', { password: 'newpassword' }, true],
      ['the user becomes INACTIVE', { status: 'INACTIVE' as const }, false],
      ['the user becomes PENDING', { status: 'PENDING' as const }, false],
    ])(
      'should revoke every session when %s',
      async (_case, input, passwordSet) => {
        await useCase.execute('1', input);

        expect(eventPublisher.publish).toHaveBeenCalledWith(
          new UserCredentialsChangedEvent('1', passwordSet),
        );
        // Revokes after the update, so the old password cannot log in again
        expect(userRepository.update.mock.invocationCallOrder[0]).toBeLessThan(
          eventPublisher.publish.mock.invocationCallOrder[0],
        );
      },
    );

    it.each([
      ['only the name changes', { name: 'New' }],
      ['the status stays ACTIVE', { status: 'ACTIVE' as const }],
    ])('should keep the sessions when %s', async (_case, input) => {
      await useCase.execute('1', input);

      expect(eventPublisher.publish).not.toHaveBeenCalled();
    });

    it('should fail the update when the revocation fails', async () => {
      eventPublisher.publish.mockRejectedValue(new Error('db down'));

      await expect(
        useCase.execute('1', { password: 'newpassword' }),
      ).rejects.toThrow('db down');
    });
  });

  it('should allow clearing avatarUrl with null', async () => {
    const userData = {
      id: '1',
      email: 'old@test.com',
      password: 'old',
      name: 'Old',
      avatarUrl: 'https://example.com/avatar.png',
    };
    const user = testUser(userData);
    userRepository.findById.mockResolvedValue(user);
    userRepository.update.mockResolvedValue(
      testUser({ ...userData, avatarUrl: null }),
    );

    await useCase.execute('1', { avatarUrl: null });

    expect(userRepository.update).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({ avatarUrl: null }),
    );
  });

  it('should keep avatarUrl when it is omitted', async () => {
    const userData = {
      id: '1',
      email: 'old@test.com',
      name: 'Old',
      avatarUrl: 'https://example.com/avatar.png',
    };
    const user = testUser(userData);
    userRepository.findById.mockResolvedValue(user);
    userRepository.update.mockResolvedValue(
      testUser({ ...userData, name: 'New' }),
    );

    await useCase.execute('1', { name: 'New' });

    expect(userRepository.update).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({ avatarUrl: 'https://example.com/avatar.png' }),
    );
  });

  it('should not check email if not provided', async () => {
    const userData = { id: '1', email: 'old@test.com', name: 'Old' };
    const user = testUser(userData);
    userRepository.findById.mockResolvedValue(user);
    userRepository.update.mockResolvedValue(
      testUser({ ...userData, name: 'New' }),
    );

    await useCase.execute('1', { name: 'New' });

    expect(userRepository.existsByEmail).not.toHaveBeenCalled();
  });

  it('should not check email if email is the same as existing', async () => {
    const userData = { id: '1', email: 'old@test.com', name: 'Old' };
    const user = testUser(userData);
    userRepository.findById.mockResolvedValue(user);
    userRepository.update.mockResolvedValue(
      testUser({ ...userData, name: 'New' }),
    );

    await useCase.execute('1', { email: 'old@test.com' });

    expect(userRepository.existsByEmail).not.toHaveBeenCalled();
  });

  it('should update email if new email is not in use', async () => {
    const userData = { id: '1', email: 'old@test.com', name: 'Old' };
    const user = testUser(userData);
    userRepository.findById.mockResolvedValue(user);
    userRepository.existsByEmail.mockResolvedValue(false);
    userRepository.update.mockResolvedValue(
      testUser({ ...userData, email: 'new@test.com' }),
    );

    const result = await useCase.execute('1', { email: 'new@test.com' });

    expect(result.email).toBe('new@test.com');
    expect(userRepository.existsByEmail).toHaveBeenCalledWith('new@test.com');
    expect(userRepository.update).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({ email: 'new@test.com', emailVerifiedAt: null }),
    );
  });

  it('should not treat the same email in another case as a change', async () => {
    const userData = { id: '1', email: 'old@test.com', name: 'Old' };
    userRepository.findById.mockResolvedValue(testUser(userData));
    userRepository.update.mockResolvedValue(testUser(userData));

    await useCase.execute('1', { email: 'Old@Test.com' });

    expect(userRepository.existsByEmail).not.toHaveBeenCalled();
    expect(userRepository.update).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({ email: 'old@test.com' }),
    );
    expect(userRepository.update.mock.calls[0][1]).not.toHaveProperty(
      'emailVerifiedAt',
    );
  });

  it('should check and store a new email in lower case', async () => {
    const userData = { id: '1', email: 'old@test.com', name: 'Old' };
    userRepository.findById.mockResolvedValue(testUser(userData));
    userRepository.existsByEmail.mockResolvedValue(false);
    userRepository.update.mockResolvedValue(
      testUser({ ...userData, email: 'new@test.com' }),
    );

    await useCase.execute('1', { email: ' New@Test.com' });

    expect(userRepository.existsByEmail).toHaveBeenCalledWith('new@test.com');
    expect(userRepository.update).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({ email: 'new@test.com' }),
    );
  });
});
