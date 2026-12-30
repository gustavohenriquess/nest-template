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
  let roleRepository: jest.Mocked<RoleRepository>;

  beforeEach(() => {
    roleRepository = {
      create: jest.fn(),
      findById: jest.fn(),
      findByName: jest.fn(),
      findAll: jest.fn(),
      update: jest.fn(),
      deleteIfUnused: jest.fn().mockResolvedValue(true),
    };
    useCase = new DeleteRoleUseCase(roleRepository);
  });

  it('should throw NotFoundError if role not found', async () => {
    roleRepository.findById.mockResolvedValue(null);
    await expect(useCase.execute('1')).rejects.toThrow(NotFoundError);
  });

  it('should not delete the ADMIN role', async () => {
    roleRepository.findById.mockResolvedValue({ id: '1', name: 'ADMIN' });

    await expect(useCase.execute('1')).rejects.toThrow(BusinessRuleError);
    expect(roleRepository.deleteIfUnused).not.toHaveBeenCalled();
  });

  it('should not delete a role assigned to users', async () => {
    roleRepository.findById.mockResolvedValue({ id: '1', name: 'EDITOR' });
    roleRepository.deleteIfUnused.mockResolvedValue(false);

    await expect(useCase.execute('1')).rejects.toThrow(ConflictError);
  });

  it('should delete role', async () => {
    roleRepository.findById.mockResolvedValue({ id: '1', name: 'EDITOR' });

    await useCase.execute('1');
    expect(roleRepository.deleteIfUnused).toHaveBeenCalledWith('1');
  });
});
