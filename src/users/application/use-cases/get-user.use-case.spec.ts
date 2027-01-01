import type { Mocked } from 'vitest';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import {
  type CreateUserProps,
  User as UserEntity,
  UserStatus as UserStatusEnum,
} from '@/users/domain/entities/user.entity';
import type { UserRepository } from '@/users/domain/repositories/user.repository';
import { GetUserUseCase } from './get-user.use-case';
import { NotFoundError } from '@/core/errors/domain.error';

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

describe('GetUserUseCase', () => {
  let useCase: GetUserUseCase;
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
    useCase = new GetUserUseCase(userRepository);
  });

  it('should throw NotFoundError if user not found', async () => {
    userRepository.findById.mockResolvedValue(null);

    await expect(useCase.execute('1')).rejects.toThrow(NotFoundError);
  });

  it('should return user if found', async () => {
    userRepository.findById.mockResolvedValue(
      testUser({ id: '1', name: 'Test' }),
    );

    const result = await useCase.execute('1');

    expect(result.name).toBe('Test');
  });
});
