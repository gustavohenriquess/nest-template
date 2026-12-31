import type { Mocked } from 'vitest';
import { Role } from '@/roles/domain/entities/role.entity';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
/* eslint-disable @typescript-eslint/unbound-method */
import type { RoleRepository } from '@/roles/domain/repositories/role.repository';
import { GetRolesUseCase } from './get-roles.use-case';

describe('GetRolesUseCase', () => {
  let useCase: GetRolesUseCase;
  let roleRepository: Mocked<RoleRepository>;

  beforeEach(() => {
    roleRepository = {
      create: vi.fn(),
      findById: vi.fn(),
      findByName: vi.fn(),
      findAll: vi.fn(),
      update: vi.fn(),
      deleteIfUnused: vi.fn(),
    };
    useCase = new GetRolesUseCase(roleRepository);
  });

  it('should return the requested page of roles', async () => {
    const page = {
      items: [Role.create({ name: 'Test' }, new UniqueEntityId('1'))],
      total: 11,
    };
    roleRepository.findAll.mockResolvedValue(page);

    await expect(useCase.execute(2, 10)).resolves.toEqual(page);
    expect(roleRepository.findAll).toHaveBeenCalledWith(2, 10, undefined);
  });
});
