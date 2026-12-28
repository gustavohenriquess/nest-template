/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import { DeletePermissionUseCase } from './delete-permission.use-case';
import { ConflictError, EntityNotFoundError } from '@/core/errors/domain.error';

describe('DeletePermissionUseCase', () => {
  let useCase: DeletePermissionUseCase;
  let permissionRepository: any;

  beforeEach(() => {
    permissionRepository = {
      findById: jest.fn(),
      deleteIfUnused: jest.fn().mockResolvedValue(true),
    };
    useCase = new DeletePermissionUseCase(permissionRepository);
  });

  it('should throw EntityNotFoundError if permission not found', async () => {
    permissionRepository.findById.mockResolvedValue(null);
    await expect(useCase.execute('1')).rejects.toThrow(EntityNotFoundError);
  });

  it('should not delete a permission in use', async () => {
    permissionRepository.findById.mockResolvedValue({ id: '1', name: 'admin' });
    permissionRepository.deleteIfUnused.mockResolvedValue(false);

    await expect(useCase.execute('1')).rejects.toThrow(ConflictError);
  });

  it('should delete permission', async () => {
    permissionRepository.findById.mockResolvedValue({ id: '1', name: 'admin' });

    await useCase.execute('1');
    expect(permissionRepository.deleteIfUnused).toHaveBeenCalledWith('1');
  });
});
