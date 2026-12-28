/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import { CreateUserUseCase } from './create-user.use-case';
import { ConflictError } from '@/core/errors/domain.error';

describe('CreateUserUseCase', () => {
  let useCase: CreateUserUseCase;
  let userRepository: any;
  let passwordHasher: any;

  beforeEach(() => {
    userRepository = {
      existsByEmail: jest.fn(),
      create: jest.fn(),
    };
    passwordHasher = { hash: jest.fn().mockResolvedValue('hashed_password') };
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
    expect(userRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ avatarUrl: null, status: 'PENDING' }),
    );
  });

  it('should persist the avatarUrl and always start PENDING', async () => {
    userRepository.existsByEmail.mockResolvedValue(false);
    userRepository.create.mockImplementation((user: unknown) => user);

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
