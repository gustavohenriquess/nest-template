import type { Mocked } from 'vitest';
import { Role } from '@/roles/domain/entities/role.entity';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { Test, type TestingModule } from '@nestjs/testing';
import { ROLES_KEY } from '@/core/auth/decorators/roles.decorator';
import { RoleResponseDto } from '@/roles/interface/dto/role.dto';
import { RolesController } from './roles.controller';
import { CreateRoleUseCase } from '@/roles/application/use-cases/create-role.use-case';
import { GetRolesUseCase } from '@/roles/application/use-cases/get-roles.use-case';
import { GetRoleUseCase } from '@/roles/application/use-cases/get-role.use-case';
import { UpdateRoleUseCase } from '@/roles/application/use-cases/update-role.use-case';
import { DeleteRoleUseCase } from '@/roles/application/use-cases/delete-role.use-case';

describe('RolesController', () => {
  let controller: RolesController;
  let createUseCase: Mocked<Pick<CreateRoleUseCase, 'execute'>>;
  let getListUseCase: Mocked<Pick<GetRolesUseCase, 'execute'>>;
  let getOneUseCase: Mocked<Pick<GetRoleUseCase, 'execute'>>;
  let updateUseCase: Mocked<Pick<UpdateRoleUseCase, 'execute'>>;
  let deleteUseCase: Mocked<Pick<DeleteRoleUseCase, 'execute'>>;

  beforeEach(async () => {
    createUseCase = { execute: vi.fn() };
    getListUseCase = { execute: vi.fn() };
    getOneUseCase = { execute: vi.fn() };
    updateUseCase = { execute: vi.fn() };
    deleteUseCase = { execute: vi.fn() };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [RolesController],
      providers: [
        { provide: CreateRoleUseCase, useValue: createUseCase },
        { provide: GetRolesUseCase, useValue: getListUseCase },
        { provide: GetRoleUseCase, useValue: getOneUseCase },
        { provide: UpdateRoleUseCase, useValue: updateUseCase },
        { provide: DeleteRoleUseCase, useValue: deleteUseCase },
      ],
    }).compile();

    controller = module.get<RolesController>(RolesController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('should require ADMIN role at controller level', () => {
    const roles = Reflect.getMetadata(ROLES_KEY, RolesController) as string[];
    expect(roles).toEqual(['ADMIN']);
  });

  it('should create a role', async () => {
    createUseCase.execute.mockResolvedValue(
      Role.create({ name: 'ADMIN' }, new UniqueEntityId('1')),
    );
    const result = await controller.create({ name: 'ADMIN' });
    expect(result.id.toString()).toBe('1');
    expect(createUseCase.execute).toHaveBeenCalledWith({ name: 'ADMIN' });
  });

  it('should get roles', async () => {
    getListUseCase.execute.mockResolvedValue({
      items: [Role.create({ name: 'Test' }, new UniqueEntityId('1'))],
      total: 11,
    });
    const result = await controller.findAll({
      page: 1,
      limit: 10,
      sortBy: 'name',
      sortOrder: 'asc',
    });
    expect(result.data[0]).toBeInstanceOf(RoleResponseDto);
    expect(result.meta.pagination).toMatchObject({ total: 11, totalPages: 2 });
    expect(getListUseCase.execute).toHaveBeenCalledWith(1, 10, {
      sortBy: 'name',
      sortOrder: 'asc',
    });
  });

  it('should get one role', async () => {
    getOneUseCase.execute.mockResolvedValue(
      Role.create({ name: 'ADMIN' }, new UniqueEntityId('1')),
    );
    const result = await controller.findOne({ id: '1' });
    expect(result.id.toString()).toBe('1');
    expect(getOneUseCase.execute).toHaveBeenCalledWith('1');
  });

  it('should update a role', async () => {
    updateUseCase.execute.mockResolvedValue(
      Role.create({ name: 'ADMIN_UPDATED' }, new UniqueEntityId('1')),
    );
    const result = await controller.update(
      { id: '1' },
      { name: 'ADMIN_UPDATED' },
    );
    expect(result.name).toBe('ADMIN_UPDATED');
    expect(updateUseCase.execute).toHaveBeenCalledWith('1', {
      name: 'ADMIN_UPDATED',
    });
  });

  it('should delete a role', async () => {
    deleteUseCase.execute.mockResolvedValue(undefined);
    await controller.remove({ id: '1' });
    expect(deleteUseCase.execute).toHaveBeenCalledWith('1');
  });
});
