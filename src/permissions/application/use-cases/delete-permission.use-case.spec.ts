/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import { DeletePermissionUseCase } from './delete-permission.use-case';
import { ConflictError, EntityNotFoundError } from '@/core/errors/domain.error';

describe('DeletePermissionUseCase', () => {
  let useCase: DeletePermissionUseCase;
  let permissionRepository: any;
  let logger: any;

  beforeEach(() => {
    permissionRepository = {
      findById: jest.fn(),
      isInUse: jest.fn().mockResolvedValue(false),
      delete: jest.fn(),
    };
    logger = {
      info: jest.fn(),
      error: jest.fn(),
      warn: jest.fn(),
      debug: jest.fn(),
    };
    useCase = new DeletePermissionUseCase(permissionRepository, logger);
  });

  it('should throw EntityNotFoundError if permission not found', async () => {
    permissionRepository.findById.mockResolvedValue(null);
    await expect(useCase.execute('1')).rejects.toThrow(EntityNotFoundError);
  });

  it('should not delete a permission in use', async () => {
    permissionRepository.findById.mockResolvedValue({ id: '1', name: 'admin' });
    permissionRepository.isInUse.mockResolvedValue(true);

    await expect(useCase.execute('1')).rejects.toThrow(ConflictError);
    expect(permissionRepository.delete).not.toHaveBeenCalled();
  });

  it('should delete permission', async () => {
    permissionRepository.findById.mockResolvedValue({ id: '1', name: 'admin' });
    permissionRepository.delete.mockResolvedValue();

    await useCase.execute('1');
    expect(permissionRepository.delete).toHaveBeenCalledWith('1');
  });
});
