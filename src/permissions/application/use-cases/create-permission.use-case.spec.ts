import type { Mocked } from 'vitest';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { Permission } from '@/permissions/domain/entities/permission.entity';
/* eslint-disable @typescript-eslint/unbound-method */
import type { PermissionRepository } from '@/permissions/domain/repositories/permission.repository';
import { CreatePermissionUseCase } from './create-permission.use-case';
import { ConflictError } from '@/core/errors/domain.error';

describe('CreatePermissionUseCase', () => {
  let useCase: CreatePermissionUseCase;
  let permissionRepository: Mocked<PermissionRepository>;

  beforeEach(() => {
    permissionRepository = {
      create: vi.fn(),
      findById: vi.fn(),
      findByName: vi.fn(),
      findByIds: vi.fn(),
      findAll: vi.fn(),
      update: vi.fn(),
      deleteIfUnused: vi.fn(),
    };
    useCase = new CreatePermissionUseCase(permissionRepository);
  });

  it('should throw ConflictError if permission name already exists', async () => {
    permissionRepository.findByName.mockResolvedValue(
      Permission.create({ name: 'admin' }, new UniqueEntityId('1')),
    );

    await expect(useCase.execute({ name: 'admin' })).rejects.toThrow(
      ConflictError,
    );
  });

  it('should successfully create a permission', async () => {
    permissionRepository.findByName.mockResolvedValue(null);
    permissionRepository.create.mockResolvedValue(
      Permission.create(
        { name: 'admin', createdAt: new Date(), updatedAt: new Date() },
        new UniqueEntityId('1'),
      ),
    );

    const result = await useCase.execute({ name: 'admin' });
    expect(result.id).toBeDefined();
    expect(result.name).toBe('admin');
    expect(permissionRepository.create).toHaveBeenCalled();
  });
});
