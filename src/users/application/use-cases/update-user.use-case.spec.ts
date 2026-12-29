/* eslint-disable @typescript-eslint/unbound-method */
import type { UserRepository } from '@/users/domain/repositories/user.repository';
import type { PasswordHasher } from '@/users/domain/password-hasher';
import { User } from '@/users/domain/entities/user.entity';
import { type PinoLogger } from 'nestjs-pino';
import { UpdateUserUseCase } from './update-user.use-case';
import { NotFoundError, ConflictError } from '@/core/errors/domain.error';

describe('UpdateUserUseCase', () => {
  let useCase: UpdateUserUseCase;
  let userRepository: jest.Mocked<UserRepository>;
  let passwordHasher: jest.Mocked<PasswordHasher>;
  let logger: jest.Mocked<Pick<PinoLogger, 'info' | 'error'>>;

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
    logger = {
      info: jest.fn(),
      error: jest.fn(),
    };
    useCase = new UpdateUserUseCase(
      userRepository,
      passwordHasher,
      logger as unknown as PinoLogger,
    );
  });

  it('should throw NotFoundError if user not found', async () => {
    userRepository.findById.mockResolvedValue(null);

    await expect(useCase.execute('1', {})).rejects.toThrow(NotFoundError);
  });

  it('should throw ConflictError if email is already in use by another user', async () => {
    userRepository.findById.mockResolvedValue(
      new User({ id: '1', email: 'old@test.com' }),
    );
    userRepository.existsByEmail.mockResolvedValue(true);

    await expect(
      useCase.execute('1', { email: 'new@test.com' }),
    ).rejects.toThrow(ConflictError);
  });

  it('should update user successfully', async () => {
    const user = new User({
      id: '1',
      email: 'old@test.com',
      password: 'old',
      name: 'Old',
    });
    userRepository.findById.mockResolvedValue(user);
    userRepository.update.mockResolvedValue(new User({ ...user, name: 'New' }));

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
    const user = new User({
      id: '1',
      email: 'old@test.com',
      password: 'old',
      name: 'Old',
    });
    userRepository.findById.mockResolvedValue(user);
    userRepository.update.mockResolvedValue(new User({ ...user, name: 'New' }));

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

  it('should allow clearing avatarUrl with null', async () => {
    const user = new User({
      id: '1',
      email: 'old@test.com',
      password: 'old',
      name: 'Old',
      avatarUrl: 'https://example.com/avatar.png',
    });
    userRepository.findById.mockResolvedValue(user);
    userRepository.update.mockResolvedValue(
      new User({ ...user, avatarUrl: null }),
    );

    await useCase.execute('1', { avatarUrl: null });

    expect(userRepository.update).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({ avatarUrl: null }),
    );
  });

  it('should keep avatarUrl when it is omitted', async () => {
    const user = new User({
      id: '1',
      email: 'old@test.com',
      name: 'Old',
      avatarUrl: 'https://example.com/avatar.png',
    });
    userRepository.findById.mockResolvedValue(user);
    userRepository.update.mockResolvedValue(new User({ ...user, name: 'New' }));

    await useCase.execute('1', { name: 'New' });

    expect(userRepository.update).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({ avatarUrl: 'https://example.com/avatar.png' }),
    );
  });

  it('should not check email if not provided', async () => {
    const user = new User({ id: '1', email: 'old@test.com', name: 'Old' });
    userRepository.findById.mockResolvedValue(user);
    userRepository.update.mockResolvedValue(new User({ ...user, name: 'New' }));

    await useCase.execute('1', { name: 'New' });

    expect(userRepository.existsByEmail).not.toHaveBeenCalled();
  });

  it('should not check email if email is the same as existing', async () => {
    const user = new User({ id: '1', email: 'old@test.com', name: 'Old' });
    userRepository.findById.mockResolvedValue(user);
    userRepository.update.mockResolvedValue(new User({ ...user, name: 'New' }));

    await useCase.execute('1', { email: 'old@test.com' });

    expect(userRepository.existsByEmail).not.toHaveBeenCalled();
  });

  it('should update email if new email is not in use', async () => {
    const user = new User({ id: '1', email: 'old@test.com', name: 'Old' });
    userRepository.findById.mockResolvedValue(user);
    userRepository.existsByEmail.mockResolvedValue(false);
    userRepository.update.mockResolvedValue(
      new User({ ...user, email: 'new@test.com' }),
    );

    const result = await useCase.execute('1', { email: 'new@test.com' });

    expect(result.email).toBe('new@test.com');
    expect(userRepository.existsByEmail).toHaveBeenCalledWith('new@test.com');
  });
});
