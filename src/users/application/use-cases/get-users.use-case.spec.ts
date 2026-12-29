/* eslint-disable @typescript-eslint/unbound-method */
import type { UserRepository } from '@/users/domain/repositories/user.repository';
import { User } from '@/users/domain/entities/user.entity';
import { GetUsersUseCase } from './get-users.use-case';

describe('GetUsersUseCase', () => {
  let useCase: GetUsersUseCase;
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
    useCase = new GetUsersUseCase(userRepository);
  });

  it('should return the requested page of users', async () => {
    const page = { items: [new User({ id: '1', name: 'Test' })], total: 11 };
    userRepository.findAll.mockResolvedValue(page);

    await expect(useCase.execute(2, 10)).resolves.toEqual(page);
    expect(userRepository.findAll).toHaveBeenCalledWith(2, 10, undefined);
  });
});
