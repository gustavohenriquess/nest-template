/* eslint-disable @typescript-eslint/unbound-method */
import type { PermissionRepository } from '@/permissions/domain/repositories/permission.repository';
import type { RoleRepository } from '@/roles/domain/repositories/role.repository';
import { CreateRoleUseCase } from './create-role.use-case';
import { ConflictError, NotFoundError } from '@/core/errors/domain.error';

describe('CreateRoleUseCase', () => {
  let useCase: CreateRoleUseCase;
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
    useCase = new CreateRoleUseCase(roleRepository, permissionRepository);
  });

  it('should throw ConflictError if role name already exists', async () => {
    roleRepository.findByName.mockResolvedValue({ id: '1', name: 'ADMIN' });

    await expect(useCase.execute({ name: 'ADMIN' })).rejects.toThrow(
      ConflictError,
    );
  });

  it('should successfully create a role', async () => {
    roleRepository.findByName.mockResolvedValue(null);
    roleRepository.create.mockResolvedValue({
      id: '1',
      name: 'ADMIN',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const result = await useCase.execute({ name: 'ADMIN' });
    expect(result.id).toBeDefined();
    expect(result.name).toBe('ADMIN');
    expect(roleRepository.create).toHaveBeenCalled();
  });

  it('should throw NotFoundError if any permission does not exist', async () => {
    roleRepository.findByName.mockResolvedValue(null);
    permissionRepository.findByIds.mockResolvedValue([
      { id: 'p1', name: 'p1' },
    ]);

    await expect(
      useCase.execute({ name: 'EDITOR', permissionIds: ['p1', 'p2'] }),
    ).rejects.toThrow(NotFoundError);
    expect(roleRepository.create).not.toHaveBeenCalled();
  });

  it('should attach the resolved permissions', async () => {
    roleRepository.findByName.mockResolvedValue(null);
    permissionRepository.findByIds.mockResolvedValue([
      { id: 'p1', name: 'p1' },
      { id: 'p2', name: 'p2' },
    ]);
    roleRepository.create.mockResolvedValue({ id: '1', name: 'EDITOR' });

    await useCase.execute({ name: 'EDITOR', permissionIds: ['p1', 'p2'] });
    expect(roleRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        permissions: [
          { id: 'p1', name: 'p1' },
          { id: 'p2', name: 'p2' },
        ],
      }),
    );
  });
});
