import type { PermissionRepository } from '@/permissions/domain/repositories/permission.repository';
import { GetPermissionUseCase } from './get-permission.use-case';
import { NotFoundError } from '@/core/errors/domain.error';

describe('GetPermissionUseCase', () => {
  let useCase: GetPermissionUseCase;
  let permissionRepository: jest.Mocked<PermissionRepository>;

  beforeEach(() => {
    permissionRepository = {
      create: jest.fn(),
      findById: jest.fn(),
      findByName: jest.fn(),
      findByIds: jest.fn(),
      findAll: jest.fn(),
      update: jest.fn(),
      deleteIfUnused: jest.fn(),
    };
    useCase = new GetPermissionUseCase(permissionRepository);
  });

  it('should throw NotFoundError if permission not found', async () => {
    permissionRepository.findById.mockResolvedValue(null);
    await expect(useCase.execute('1')).rejects.toThrow(NotFoundError);
  });

  it('should return a permission', async () => {
    permissionRepository.findById.mockResolvedValue({
      id: '1',
      name: 'admin',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const result = await useCase.execute('1');
    expect(result.id).toBe('1');
  });
});
