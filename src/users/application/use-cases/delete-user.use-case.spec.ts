/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import { DeleteUserUseCase } from './delete-user.use-case';
import { EntityNotFoundError } from '@/core/errors/domain.error';
import { UserDeletedEvent } from '../../domain/events/user-deleted.event';

describe('DeleteUserUseCase', () => {
  let useCase: DeleteUserUseCase;
  let userRepository: any;
  let eventPublisher: any;

  beforeEach(() => {
    userRepository = {
      findById: jest.fn(),
      delete: jest.fn(),
    };
    eventPublisher = { publish: jest.fn().mockResolvedValue(undefined) };
    useCase = new DeleteUserUseCase(userRepository, eventPublisher);
  });

  it('should throw EntityNotFoundError if user not found', async () => {
    userRepository.findById.mockResolvedValue(null);

    await expect(useCase.execute('1')).rejects.toThrow(EntityNotFoundError);
    expect(eventPublisher.publish).not.toHaveBeenCalled();
  });

  it('should not delete the user if revoking sessions fails', async () => {
    userRepository.findById.mockResolvedValue({ id: '1' });
    eventPublisher.publish.mockRejectedValue(new Error('db down'));

    await expect(useCase.execute('1')).rejects.toThrow('db down');
    expect(userRepository.delete).not.toHaveBeenCalled();
  });

  it('should revoke all sessions and delete user if found', async () => {
    userRepository.findById.mockResolvedValue({ id: '1' });
    userRepository.delete.mockResolvedValue(undefined);

    await useCase.execute('1');

    expect(eventPublisher.publish).toHaveBeenCalledWith(
      new UserDeletedEvent('1'),
    );
    expect(userRepository.delete).toHaveBeenCalledWith('1');
  });
});
