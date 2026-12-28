/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import { DeleteUserUseCase } from './delete-user.use-case';
import { EntityNotFoundError } from '@/core/errors/domain.error';

describe('DeleteUserUseCase', () => {
  let useCase: DeleteUserUseCase;
  let userRepository: any;
  let logoutAllUseCase: any;
  let logger: any;

  beforeEach(() => {
    userRepository = {
      findById: jest.fn(),
      delete: jest.fn(),
    };
    logoutAllUseCase = { execute: jest.fn() };
    logger = {
      info: jest.fn(),
      error: jest.fn(),
      warn: jest.fn(),
      debug: jest.fn(),
    };
    useCase = new DeleteUserUseCase(userRepository, logoutAllUseCase, logger);
  });

  it('should throw EntityNotFoundError if user not found', async () => {
    userRepository.findById.mockResolvedValue(null);

    await expect(useCase.execute('1')).rejects.toThrow(EntityNotFoundError);
    expect(logoutAllUseCase.execute).not.toHaveBeenCalled();
  });

  it('should not delete the user if revoking sessions fails', async () => {
    userRepository.findById.mockResolvedValue({ id: '1' });
    logoutAllUseCase.execute.mockRejectedValue(new Error('db down'));

    await expect(useCase.execute('1')).rejects.toThrow('db down');
    expect(userRepository.delete).not.toHaveBeenCalled();
  });

  it('should revoke all sessions and delete user if found', async () => {
    userRepository.findById.mockResolvedValue({ id: '1' });
    userRepository.delete.mockResolvedValue(undefined);

    await useCase.execute('1');

    expect(logoutAllUseCase.execute).toHaveBeenCalledWith({ userId: '1' });
    expect(userRepository.delete).toHaveBeenCalledWith('1');
  });
});
