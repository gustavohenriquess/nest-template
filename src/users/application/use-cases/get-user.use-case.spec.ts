import type { UserRepository } from '@/users/domain/repositories/user.repository';
import { User } from '@/users/domain/entities/user.entity';
import { GetUserUseCase } from './get-user.use-case';
import { NotFoundError } from '@/core/errors/domain.error';

describe('GetUserUseCase', () => {
  let useCase: GetUserUseCase;
  let userRepository: jest.Mocked<UserRepository>;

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
    useCase = new GetUserUseCase(userRepository);
  });

  it('should throw NotFoundError if user not found', async () => {
    userRepository.findById.mockResolvedValue(null);

    await expect(useCase.execute('1')).rejects.toThrow(NotFoundError);
  });

  it('should return user if found', async () => {
    userRepository.findById.mockResolvedValue(
      new User({ id: '1', name: 'Test' }),
    );

    const result = await useCase.execute('1');

    expect(result.name).toBe('Test');
  });
});
