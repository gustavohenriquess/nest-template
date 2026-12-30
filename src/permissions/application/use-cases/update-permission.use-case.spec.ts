import type { Mocked } from 'vitest';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { Permission } from '@/permissions/domain/entities/permission.entity';
/* eslint-disable @typescript-eslint/unbound-method */
import type { PermissionRepository } from '@/permissions/domain/repositories/permission.repository';
import { UpdatePermissionUseCase } from './update-permission.use-case';
import { NotFoundError, ConflictError } from '@/core/errors/domain.error';

describe('UpdatePermissionUseCase', () => {
  let useCase: UpdatePermissionUseCase;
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
    useCase = new UpdatePermissionUseCase(permissionRepository);
  });

  it('should throw NotFoundError if permission not found', async () => {
    permissionRepository.findById.mockResolvedValue(null);
    await expect(useCase.execute('1', { name: 'admin' })).rejects.toThrow(
      NotFoundError,
    );
  });

  it('should throw ConflictError if name is taken by another permission', async () => {
    permissionRepository.findById.mockResolvedValue(
      Permission.create({ name: 'old_name' }, new UniqueEntityId('1')),
    );
    permissionRepository.findByName.mockResolvedValue(
      Permission.create({ name: 'admin' }, new UniqueEntityId('2')),
    );

    await expect(useCase.execute('1', { name: 'admin' })).rejects.toThrow(
      ConflictError,
    );
  });

  it('should update permission', async () => {
    permissionRepository.findById.mockResolvedValue(
      Permission.create({ name: 'old_name' }, new UniqueEntityId('1')),
    );
    permissionRepository.findByName.mockResolvedValue(null);
    permissionRepository.update.mockResolvedValue(
      Permission.create(
        { name: 'admin', createdAt: new Date(), updatedAt: new Date() },
        new UniqueEntityId('1'),
      ),
    );

    const result = await useCase.execute('1', { name: 'admin' });
    expect(result.name).toBe('admin');
  });

  it('should skip the uniqueness lookup when the name is unchanged', async () => {
    permissionRepository.findById.mockResolvedValue(
      Permission.create({ name: 'admin' }, new UniqueEntityId('1')),
    );
    permissionRepository.update.mockResolvedValue(
      Permission.create({ name: 'admin' }, new UniqueEntityId('1')),
    );

    await useCase.execute('1', { name: 'admin', description: 'New' });

    expect(permissionRepository.findByName).not.toHaveBeenCalled();
    expect(permissionRepository.update).toHaveBeenCalledWith('1', {
      name: 'admin',
      description: 'New',
    });
  });
});
