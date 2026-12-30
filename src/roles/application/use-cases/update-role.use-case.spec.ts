/* eslint-disable @typescript-eslint/unbound-method */
import type { PermissionRepository } from '@/permissions/domain/repositories/permission.repository';
import type { RoleRepository } from '@/roles/domain/repositories/role.repository';
import { UpdateRoleUseCase } from './update-role.use-case';
import { NotFoundError, ConflictError } from '@/core/errors/domain.error';

describe('UpdateRoleUseCase', () => {
  let useCase: UpdateRoleUseCase;
  let roleRepository: jest.Mocked<RoleRepository>;
  let permissionRepository: jest.Mocked<PermissionRepository>;

  beforeEach(() => {
    roleRepository = {
      create: jest.fn(),
      findById: jest.fn(),
      findByName: jest.fn(),
      findAll: jest.fn(),
      update: jest.fn(),
      deleteIfUnused: jest.fn(),
    };
    permissionRepository = {
      create: jest.fn(),
      findById: jest.fn(),
      findByName: jest.fn(),
      findByIds: jest.fn(),
      findAll: jest.fn(),
      update: jest.fn(),
      deleteIfUnused: jest.fn(),
    };
    useCase = new UpdateRoleUseCase(roleRepository, permissionRepository);
  });

  it('should throw NotFoundError if role not found', async () => {
    roleRepository.findById.mockResolvedValue(null);
    await expect(useCase.execute('1', { name: 'ADMIN' })).rejects.toThrow(
      NotFoundError,
    );
  });

  it('should throw ConflictError if name is taken by another role', async () => {
    roleRepository.findById.mockResolvedValue({ id: '1', name: 'OLD_ROLE' });
    roleRepository.findByName.mockResolvedValue({ id: '2', name: 'ADMIN' });

    await expect(useCase.execute('1', { name: 'ADMIN' })).rejects.toThrow(
      ConflictError,
    );
  });

  it('should update role', async () => {
    roleRepository.findById.mockResolvedValue({ id: '1', name: 'OLD_ROLE' });
    roleRepository.findByName.mockResolvedValue(null);
    roleRepository.update.mockResolvedValue({
      id: '1',
      name: 'ADMIN',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const result = await useCase.execute('1', { name: 'ADMIN' });
    expect(result.name).toBe('ADMIN');
  });

  it('should throw NotFoundError if any permission does not exist', async () => {
    roleRepository.findById.mockResolvedValue({ id: '1', name: 'EDITOR' });
    permissionRepository.findByIds.mockResolvedValue([
      { id: 'p1', name: 'p1' },
    ]);

    await expect(
      useCase.execute('1', { permissionIds: ['p1', 'p2'] }),
    ).rejects.toThrow(NotFoundError);
    expect(roleRepository.update).not.toHaveBeenCalled();
  });

  it('should attach the resolved permissions', async () => {
    roleRepository.findById.mockResolvedValue({ id: '1', name: 'EDITOR' });
    permissionRepository.findByIds.mockResolvedValue([
      { id: 'p1', name: 'p1' },
      { id: 'p2', name: 'p2' },
    ]);
    roleRepository.update.mockResolvedValue({ id: '1', name: 'EDITOR' });

    await useCase.execute('1', { permissionIds: ['p1', 'p2'] });
    expect(roleRepository.update).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({
        permissions: [
          { id: 'p1', name: 'p1' },
          { id: 'p2', name: 'p2' },
        ],
      }),
    );
  });
});
