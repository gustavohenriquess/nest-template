/* eslint-disable @typescript-eslint/unbound-method */
import type { UserRepository } from '@/users/domain/repositories/user.repository';
import type { PasswordHasher } from '@/users/domain/password-hasher';
import { User, UserStatus } from '@/users/domain/entities/user.entity';
import { CreateUserUseCase } from './create-user.use-case';
import { ConflictError } from '@/core/errors/domain.error';

describe('CreateUserUseCase', () => {
  let useCase: CreateUserUseCase;
  let userRepository: jest.Mocked<UserRepository>;
  let passwordHasher: jest.Mocked<PasswordHasher>;

  beforeEach(() => {
    userRepository = {
      create: jest.fn(),
      findAll: jest.fn(),
      findById: jest.fn(),
      findWithRolesAndPermissions: jest.fn(),
      existsByEmail: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    };
    passwordHasher = {
      hash: jest.fn().mockResolvedValue('hashed_password'),
      verify: jest.fn(),
    };
    useCase = new CreateUserUseCase(userRepository, passwordHasher);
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
  });

  it('should successfully create a user', async () => {
    userRepository.existsByEmail.mockResolvedValue(false);
    userRepository.create.mockResolvedValue(
      new User({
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
