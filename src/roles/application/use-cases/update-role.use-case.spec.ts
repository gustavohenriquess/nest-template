/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import { UpdateRoleUseCase } from './update-role.use-case';
import { EntityNotFoundError, ConflictError } from '@/core/errors/domain.error';

describe('UpdateRoleUseCase', () => {
  let useCase: UpdateRoleUseCase;
  let roleRepository: any;
  let permissionRepository: any;
  let logger: any;

  beforeEach(() => {
    roleRepository = {
      findById: jest.fn(),
      findByName: jest.fn(),
      update: jest.fn(),
    };
    permissionRepository = { findByIds: jest.fn() };
    logger = {
      info: jest.fn(),
      error: jest.fn(),
      warn: jest.fn(),
      debug: jest.fn(),
    };
    useCase = new UpdateRoleUseCase(
      roleRepository,
      permissionRepository,
      logger,
    );
  });

  it('should throw EntityNotFoundError if role not found', async () => {
    roleRepository.findById.mockResolvedValue(null);
    await expect(useCase.execute('1', { name: 'ADMIN' })).rejects.toThrow(
      EntityNotFoundError,
    );
  });

  it('should throw ConflictError if name is taken by another role', async () => {
    roleRepository.findById.mockResolvedValue({ id: '1', name: 'OLD_ROLE' });
    roleRepository.findByName.mockResolvedValue({ id: '2', name: 'ADMIN' });

    await expect(useCase.execute('1', { name: 'ADMIN' })).rejects.toThrow(
      ConflictError,
    );
  });

  it('should update role', async () => {
    roleRepository.findById.mockResolvedValue({ id: '1', name: 'OLD_ROLE' });
    roleRepository.findByName.mockResolvedValue(null);
    roleRepository.update.mockResolvedValue({
      id: '1',
      name: 'ADMIN',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const result = await useCase.execute('1', { name: 'ADMIN' });
    expect(result.name).toBe('ADMIN');
  });

  it('should throw EntityNotFoundError if any permission does not exist', async () => {
    roleRepository.findById.mockResolvedValue({ id: '1', name: 'EDITOR' });
    permissionRepository.findByIds.mockResolvedValue([{ id: 'p1' }]);

    await expect(
      useCase.execute('1', { permissionIds: ['p1', 'p2'] }),
    ).rejects.toThrow(EntityNotFoundError);
    expect(roleRepository.update).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      { missingIds: ['p2'] },
      'Permission not found',
    );
  });

  it('should attach the resolved permissions', async () => {
    roleRepository.findById.mockResolvedValue({ id: '1', name: 'EDITOR' });
    permissionRepository.findByIds.mockResolvedValue([
      { id: 'p1' },
      { id: 'p2' },
    ]);
    roleRepository.update.mockResolvedValue({ id: '1', name: 'EDITOR' });

    await useCase.execute('1', { permissionIds: ['p1', 'p2'] });
    expect(roleRepository.update).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({ permissions: [{ id: 'p1' }, { id: 'p2' }] }),
    );
  });
});
