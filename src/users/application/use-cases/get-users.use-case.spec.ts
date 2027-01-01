import type { Mocked } from 'vitest';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import {
  type CreateUserProps,
  User as UserEntity,
  UserStatus as UserStatusEnum,
} from '@/users/domain/entities/user.entity';
/* eslint-disable @typescript-eslint/unbound-method */
import type { UserRepository } from '@/users/domain/repositories/user.repository';
import { GetUsersUseCase } from './get-users.use-case';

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

describe('GetUsersUseCase', () => {
  let useCase: GetUsersUseCase;
  let userRepository: Mocked<UserRepository>;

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
    useCase = new GetUsersUseCase(userRepository);
  });

  it('should return the requested page of users', async () => {
    const page = { items: [testUser({ id: '1', name: 'Test' })], total: 11 };
    userRepository.findAll.mockResolvedValue(page);

    await expect(useCase.execute(2, 10)).resolves.toEqual(page);
    expect(userRepository.findAll).toHaveBeenCalledWith(2, 10, undefined);
  });
});
