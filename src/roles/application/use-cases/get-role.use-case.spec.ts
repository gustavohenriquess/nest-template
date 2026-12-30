import { Role } from '@/roles/domain/entities/role.entity';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import type { RoleRepository } from '@/roles/domain/repositories/role.repository';
import { GetRoleUseCase } from './get-role.use-case';
import { NotFoundError } from '@/core/errors/domain.error';

describe('GetRoleUseCase', () => {
  let useCase: GetRoleUseCase;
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
    useCase = new GetRoleUseCase(roleRepository);
  });

  it('should throw NotFoundError if role not found', async () => {
    roleRepository.findById.mockResolvedValue(null);
    await expect(useCase.execute('1')).rejects.toThrow(NotFoundError);
  });

  it('should return a role', async () => {
    roleRepository.findById.mockResolvedValue(
      Role.create(
        { name: 'ADMIN', createdAt: new Date(), updatedAt: new Date() },
        new UniqueEntityId('1'),
      ),
    );
    const result = await useCase.execute('1');
    expect(result.id.toString()).toBe('1');
  });
});
