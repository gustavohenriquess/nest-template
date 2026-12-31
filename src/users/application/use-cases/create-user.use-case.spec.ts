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
import { ConflictError } from '@/core/errors/domain.error';
import type { EventPublisher } from '@/core/events/event-publisher.port';
import { UserCreatedEvent } from '@/users/domain/events/user-created.event';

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

  beforeEach(() => {
    userRepository = {
      create: vi.fn(),
      findAll: vi.fn(),
      findById: vi.fn(),
      findWithRolesAndPermissions: vi.fn(),
      findActiveByRoleOrEmail: vi.fn(),
      existsByEmail: vi.fn(),
      markEmailVerified: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    };
    passwordHasher = {
      hash: vi.fn().mockResolvedValue('hashed_password'),
      verify: vi.fn(),
    };
    eventPublisher = { publish: vi.fn().mockResolvedValue(undefined) };
    useCase = new CreateUserUseCase(
      userRepository,
      passwordHasher,
      eventPublisher,
    );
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
