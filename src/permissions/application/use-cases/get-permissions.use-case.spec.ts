import type { Mocked } from 'vitest';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { Permission } from '@/permissions/domain/entities/permission.entity';
/* eslint-disable @typescript-eslint/unbound-method */
import type { PermissionRepository } from '@/permissions/domain/repositories/permission.repository';
import { GetPermissionsUseCase } from './get-permissions.use-case';

describe('GetPermissionsUseCase', () => {
  let useCase: GetPermissionsUseCase;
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
    useCase = new GetPermissionsUseCase(permissionRepository);
  });

  it('should return the requested page of permissions', async () => {
    const page = {
      items: [Permission.create({ name: 'Test' }, new UniqueEntityId('1'))],
      total: 11,
    };
    permissionRepository.findAll.mockResolvedValue(page);

    await expect(useCase.execute(2, 10)).resolves.toEqual(page);
    expect(permissionRepository.findAll).toHaveBeenCalledWith(2, 10, undefined);
  });
});
