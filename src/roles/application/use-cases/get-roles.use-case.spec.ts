/* eslint-disable @typescript-eslint/unbound-method */
import type { RoleRepository } from '@/roles/domain/repositories/role.repository';
import { GetRolesUseCase } from './get-roles.use-case';

describe('GetRolesUseCase', () => {
  let useCase: GetRolesUseCase;
  let roleRepository: jest.Mocked<RoleRepository>;

  beforeEach(() => {
    roleRepository = {
      create: jest.fn(),
      findById: jest.fn(),
      findByName: jest.fn(),
      findAll: jest.fn(),
      update: jest.fn(),
      deleteIfUnused: jest.fn(),
    };
    useCase = new GetRolesUseCase(roleRepository);
  });

  it('should return the requested page of roles', async () => {
    const page = { items: [{ id: '1', name: 'Test' }], total: 11 };
    roleRepository.findAll.mockResolvedValue(page);

    await expect(useCase.execute(2, 10)).resolves.toEqual(page);
    expect(roleRepository.findAll).toHaveBeenCalledWith(2, 10, undefined);
  });
});
