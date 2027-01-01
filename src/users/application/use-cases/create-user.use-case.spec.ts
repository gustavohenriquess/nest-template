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
import { UserStatus } from '@/users/domain/entities/user.entity';
import { CreateUserUseCase } from './create-user.use-case';
import { BusinessRuleError, ConflictError } from '@/core/errors/domain.error';
import type { EventPublisher } from '@/core/events/event-publisher.port';
import { UserCreatedEvent } from '@/users/domain/events/user-created.event';
import type { PasswordPolicy } from '@/users/application/services/password-policy';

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

describe('CreateUserUseCase', () => {
  let useCase: CreateUserUseCase;
  let userRepository: Mocked<UserRepository>;
  let passwordHasher: Mocked<PasswordHasher>;
  let eventPublisher: Mocked<EventPublisher>;
  let passwordPolicy: Mocked<Pick<PasswordPolicy, 'assertAcceptable'>>;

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
    eventPublisher = { publish: vi.fn().mockResolvedValue(undefined) };
    passwordPolicy = { assertAcceptable: vi.fn().mockResolvedValue(undefined) };
    useCase = new CreateUserUseCase(
      userRepository,
      passwordHasher,
      eventPublisher,
      passwordPolicy as unknown as PasswordPolicy,
    );
  });

  it('should check the password against the policy with the email and name, before hashing', async () => {
    userRepository.existsByEmail.mockResolvedValue(false);
    passwordPolicy.assertAcceptable.mockRejectedValue(
      new BusinessRuleError('Password must not match your email or name'),
    );
    const input = { name: 'Test', email: 'test@test.com', password: 'p' };

    await expect(useCase.execute(input)).rejects.toThrow(BusinessRuleError);
    expect(passwordPolicy.assertAcceptable).toHaveBeenCalledWith('p', input);
    expect(passwordHasher.hash).not.toHaveBeenCalled();
    expect(userRepository.create).not.toHaveBeenCalled();
    expect(eventPublisher.publish).not.toHaveBeenCalled();
  });

  it('should throw ConflictError if email is already in use', async () => {
    userRepository.existsByEmail.mockResolvedValue(true);

    await expect(
      useCase.execute({
        name: 'Test',
        email: 'test@test.com',
        password: 'password',
      }),
    ).rejects.toThrow(ConflictError);
    expect(userRepository.create).not.toHaveBeenCalled();
    expect(eventPublisher.publish).not.toHaveBeenCalled();
  });

  it('should successfully create a user', async () => {
    userRepository.existsByEmail.mockResolvedValue(false);
    userRepository.create.mockResolvedValue(
      testUser({
        id: '1',
        name: 'Test',
        email: 'test@test.com',
        status: UserStatus.PENDING,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    );

    const result = await useCase.execute({
      name: 'Test',
      email: 'test@test.com',
      password: 'password',
    });

    expect(result).toBeDefined();
    expect(result.name).toBe('Test');
    expect(passwordHasher.hash).toHaveBeenCalledWith('password');
    expect(userRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ avatarUrl: null, status: 'PENDING' }),
    );
    expect(eventPublisher.publish).toHaveBeenCalledWith(
      new UserCreatedEvent('1', 'test@test.com'),
    );
  });

  it('should check and store the email in lower case', async () => {
    userRepository.existsByEmail.mockResolvedValue(false);
    userRepository.create.mockImplementation((user) => Promise.resolve(user));

    const result = await useCase.execute({
      name: 'Test',
      email: 'Probe-Case@Example.com',
      password: 'password',
    });

    expect(userRepository.existsByEmail).toHaveBeenCalledWith(
      'probe-case@example.com',
    );
    expect(result.email).toBe('probe-case@example.com');
  });

  it('should persist the avatarUrl and always start PENDING', async () => {
    userRepository.existsByEmail.mockResolvedValue(false);
    userRepository.create.mockImplementation((user) => Promise.resolve(user));

    await useCase.execute({
      name: 'Test',
      email: 'test@test.com',
      password: 'password',
      avatarUrl: 'https://example.com/a.png',
    });

    expect(userRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        avatarUrl: 'https://example.com/a.png',
        status: 'PENDING',
      }),
    );
  });
});
