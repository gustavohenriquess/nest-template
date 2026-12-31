import type { Mocked } from 'vitest';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { Permission } from '@/permissions/domain/entities/permission.entity';
/* eslint-disable @typescript-eslint/unbound-method */
import type { PermissionRepository } from '@/permissions/domain/repositories/permission.repository';
import { DeletePermissionUseCase } from './delete-permission.use-case';
import { ConflictError, NotFoundError } from '@/core/errors/domain.error';

describe('DeletePermissionUseCase', () => {
  let useCase: DeletePermissionUseCase;
  let permissionRepository: Mocked<PermissionRepository>;

  beforeEach(() => {
    permissionRepository = {
      create: vi.fn(),
      findById: vi.fn(),
      findByName: vi.fn(),
      findByIds: vi.fn(),
      findAll: vi.fn(),
      update: vi.fn(),
      deleteIfUnused: vi.fn().mockResolvedValue(true),
    };
    useCase = new DeletePermissionUseCase(permissionRepository);
  });

  it('should throw NotFoundError if permission not found', async () => {
    permissionRepository.findById.mockResolvedValue(null);
    await expect(useCase.execute('1')).rejects.toThrow(NotFoundError);
  });

  it('should not delete a permission in use', async () => {
    permissionRepository.findById.mockResolvedValue(
      Permission.create({ name: 'admin' }, new UniqueEntityId('1')),
    );
    permissionRepository.deleteIfUnused.mockResolvedValue(false);

    await expect(useCase.execute('1')).rejects.toThrow(ConflictError);
  });

  it('should delete permission', async () => {
    permissionRepository.findById.mockResolvedValue(
      Permission.create({ name: 'admin' }, new UniqueEntityId('1')),
    );

    await useCase.execute('1');
    expect(permissionRepository.deleteIfUnused).toHaveBeenCalledWith('1');
  });
});
