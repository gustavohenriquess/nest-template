import type { Mocked } from 'vitest';
import { Role } from '@/roles/domain/entities/role.entity';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
/* eslint-disable @typescript-eslint/unbound-method */
import type { RoleRepository } from '@/roles/domain/repositories/role.repository';
import { DeleteRoleUseCase } from './delete-role.use-case';
import {
  BusinessRuleError,
  ConflictError,
  NotFoundError,
} from '@/core/errors/domain.error';

describe('DeleteRoleUseCase', () => {
  let useCase: DeleteRoleUseCase;
  let roleRepository: Mocked<RoleRepository>;

  beforeEach(() => {
    roleRepository = {
      create: vi.fn(),
      findById: vi.fn(),
      findByName: vi.fn(),
      findAll: vi.fn(),
      update: vi.fn(),
      deleteIfUnused: vi.fn().mockResolvedValue(true),
    };
    useCase = new DeleteRoleUseCase(roleRepository);
  });

  it('should throw NotFoundError if role not found', async () => {
    roleRepository.findById.mockResolvedValue(null);
    await expect(useCase.execute('1')).rejects.toThrow(NotFoundError);
  });

  it('should not delete the ADMIN role', async () => {
    roleRepository.findById.mockResolvedValue(
      Role.create({ name: 'ADMIN' }, new UniqueEntityId('1')),
    );

    await expect(useCase.execute('1')).rejects.toThrow(BusinessRuleError);
    expect(roleRepository.deleteIfUnused).not.toHaveBeenCalled();
  });

  it('should not delete a role assigned to users', async () => {
    roleRepository.findById.mockResolvedValue(
      Role.create({ name: 'EDITOR' }, new UniqueEntityId('1')),
    );
    roleRepository.deleteIfUnused.mockResolvedValue(false);

    await expect(useCase.execute('1')).rejects.toThrow(ConflictError);
  });

  it('should delete role', async () => {
    roleRepository.findById.mockResolvedValue(
      Role.create({ name: 'EDITOR' }, new UniqueEntityId('1')),
    );

    await useCase.execute('1');
    expect(roleRepository.deleteIfUnused).toHaveBeenCalledWith('1');
  });
});
