import type { Mocked } from 'vitest';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import {
  type CreateUserProps,
  User as UserEntity,
  UserStatus as UserStatusEnum,
} from '@/users/domain/entities/user.entity';
/* eslint-disable @typescript-eslint/unbound-method */
import type { UserRepository } from '@/users/domain/repositories/user.repository';
import type { EventPublisher } from '@/core/events/event-publisher.port';
import { DeleteUserUseCase } from './delete-user.use-case';
import { NotFoundError } from '@/core/errors/domain.error';
import { UserDeletedEvent } from '@/users/domain/events/user-deleted.event';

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

describe('DeleteUserUseCase', () => {
  let useCase: DeleteUserUseCase;
  let userRepository: Mocked<UserRepository>;
  let eventPublisher: Mocked<EventPublisher>;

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
    eventPublisher = { publish: vi.fn().mockResolvedValue(undefined) };
    useCase = new DeleteUserUseCase(userRepository, eventPublisher);
  });

  it('should throw NotFoundError if user not found', async () => {
    userRepository.findById.mockResolvedValue(null);

    await expect(useCase.execute('1')).rejects.toThrow(NotFoundError);
    expect(eventPublisher.publish).not.toHaveBeenCalled();
  });

  it('should not delete the user if revoking sessions fails', async () => {
    userRepository.findById.mockResolvedValue(testUser({ id: '1' }));
    eventPublisher.publish.mockRejectedValue(new Error('db down'));

    await expect(useCase.execute('1')).rejects.toThrow('db down');
    expect(userRepository.delete).not.toHaveBeenCalled();
  });

  it('should revoke all sessions and delete user if found', async () => {
    userRepository.findById.mockResolvedValue(testUser({ id: '1' }));
    userRepository.delete.mockResolvedValue(undefined);

    await useCase.execute('1');

    expect(eventPublisher.publish).toHaveBeenCalledWith(
      new UserDeletedEvent('1'),
    );
    expect(userRepository.delete).toHaveBeenCalledWith('1');
  });
});
