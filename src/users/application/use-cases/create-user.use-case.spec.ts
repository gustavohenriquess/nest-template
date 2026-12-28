/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import { CreateUserUseCase } from './create-user.use-case';
import { ConflictError } from '@/core/errors/domain.error';

describe('CreateUserUseCase', () => {
  let useCase: CreateUserUseCase;
  let userRepository: any;
  let passwordHasher: any;
  let logger: any;

  beforeEach(() => {
    userRepository = {
      existsByEmail: jest.fn(),
      create: jest.fn(),
    };
    passwordHasher = { hash: jest.fn().mockResolvedValue('hashed_password') };
    logger = {
      info: jest.fn(),
      error: jest.fn(),
      warn: jest.fn(),
      debug: jest.fn(),
    };
    useCase = new CreateUserUseCase(userRepository, passwordHasher, logger);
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
    userRepository.create.mockResolvedValue({
      id: '1',
      name: 'Test',
      email: 'test@test.com',
      status: 'PENDING',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const result = await useCase.execute({
      name: 'Test',
      email: 'test@test.com',
      password: 'password',
    });

    expect(result).toBeDefined();
    expect(result.name).toBe('Test');
    expect(passwordHasher.hash).toHaveBeenCalledWith('password');
    expect(userRepository.create).toHaveBeenCalled();
  });
});
