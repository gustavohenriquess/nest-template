/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import { CreateRoleUseCase } from './create-role.use-case';
import { ConflictError, EntityNotFoundError } from '@/core/errors/domain.error';

describe('CreateRoleUseCase', () => {
  let useCase: CreateRoleUseCase;
  let roleRepository: any;
  let permissionRepository: any;

  beforeEach(() => {
    roleRepository = {
      findByName: jest.fn(),
      create: jest.fn(),
    };
    permissionRepository = { findByIds: jest.fn() };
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

  it('should throw EntityNotFoundError if any permission does not exist', async () => {
    roleRepository.findByName.mockResolvedValue(null);
    permissionRepository.findByIds.mockResolvedValue([{ id: 'p1' }]);

    await expect(
      useCase.execute({ name: 'EDITOR', permissionIds: ['p1', 'p2'] }),
    ).rejects.toThrow(EntityNotFoundError);
    expect(roleRepository.create).not.toHaveBeenCalled();
  });

  it('should attach the resolved permissions', async () => {
    roleRepository.findByName.mockResolvedValue(null);
    permissionRepository.findByIds.mockResolvedValue([
      { id: 'p1' },
      { id: 'p2' },
    ]);
    roleRepository.create.mockResolvedValue({ id: '1', name: 'EDITOR' });

    await useCase.execute({ name: 'EDITOR', permissionIds: ['p1', 'p2'] });
    expect(roleRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ permissions: [{ id: 'p1' }, { id: 'p2' }] }),
    );
  });
});
