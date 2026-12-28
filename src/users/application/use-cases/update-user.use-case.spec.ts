/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import { UpdateUserUseCase } from './update-user.use-case';
import { EntityNotFoundError, ConflictError } from '@/core/errors/domain.error';

describe('UpdateUserUseCase', () => {
  let useCase: UpdateUserUseCase;
  let userRepository: any;
  let passwordHasher: any;
  let logger: any;

  beforeEach(() => {
    userRepository = {
      findById: jest.fn(),
      existsByEmail: jest.fn(),
      update: jest.fn(),
    };
    passwordHasher = { hash: jest.fn().mockResolvedValue('hashed_password') };
    logger = {
      info: jest.fn(),
      error: jest.fn(),
    };
    useCase = new UpdateUserUseCase(userRepository, passwordHasher, logger);
  });

  it('should throw EntityNotFoundError if user not found', async () => {
    userRepository.findById.mockResolvedValue(null);

    await expect(useCase.execute('1', {})).rejects.toThrow(EntityNotFoundError);
  });

  it('should throw ConflictError if email is already in use by another user', async () => {
    userRepository.findById.mockResolvedValue({
      id: '1',
      email: 'old@test.com',
    });
    userRepository.existsByEmail.mockResolvedValue(true);

    await expect(
      useCase.execute('1', { email: 'new@test.com' }),
    ).rejects.toThrow(ConflictError);
  });

  it('should update user successfully', async () => {
    const user = {
      id: '1',
      email: 'old@test.com',
      password: 'old',
      name: 'Old',
    };
    userRepository.findById.mockResolvedValue(user);
    userRepository.update.mockResolvedValue({ ...user, name: 'New' });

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
    const user = {
      id: '1',
      email: 'old@test.com',
      password: 'old',
      name: 'Old',
    };
    userRepository.findById.mockResolvedValue(user);
    userRepository.update.mockResolvedValue({ ...user, name: 'New' });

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
    const user = {
      id: '1',
      email: 'old@test.com',
      password: 'old',
      name: 'Old',
      avatarUrl: 'https://example.com/avatar.png',
    };
    userRepository.findById.mockResolvedValue(user);
    userRepository.update.mockResolvedValue({ ...user, avatarUrl: null });

    await useCase.execute('1', { avatarUrl: null });

    expect(userRepository.update).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({ avatarUrl: null }),
    );
  });

  it('should keep avatarUrl when it is omitted', async () => {
    const user = {
      id: '1',
      email: 'old@test.com',
      name: 'Old',
      avatarUrl: 'https://example.com/avatar.png',
    };
    userRepository.findById.mockResolvedValue(user);
    userRepository.update.mockResolvedValue({ ...user, name: 'New' });

    await useCase.execute('1', { name: 'New' });

    expect(userRepository.update).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({ avatarUrl: 'https://example.com/avatar.png' }),
    );
  });

  it('should not check email if not provided', async () => {
    const user = { id: '1', email: 'old@test.com', name: 'Old' };
    userRepository.findById.mockResolvedValue(user);
    userRepository.update.mockResolvedValue({ ...user, name: 'New' });

    await useCase.execute('1', { name: 'New' });

    expect(userRepository.existsByEmail).not.toHaveBeenCalled();
  });

  it('should not check email if email is the same as existing', async () => {
    const user = { id: '1', email: 'old@test.com', name: 'Old' };
    userRepository.findById.mockResolvedValue(user);
    userRepository.update.mockResolvedValue({ ...user, name: 'New' });

    await useCase.execute('1', { email: 'old@test.com' });

    expect(userRepository.existsByEmail).not.toHaveBeenCalled();
  });

  it('should update email if new email is not in use', async () => {
    const user = { id: '1', email: 'old@test.com', name: 'Old' };
    userRepository.findById.mockResolvedValue(user);
    userRepository.existsByEmail.mockResolvedValue(false);
    userRepository.update.mockResolvedValue({ ...user, email: 'new@test.com' });

    const result = await useCase.execute('1', { email: 'new@test.com' });

    expect(result.email).toBe('new@test.com');
    expect(userRepository.existsByEmail).toHaveBeenCalledWith('new@test.com');
  });
});
