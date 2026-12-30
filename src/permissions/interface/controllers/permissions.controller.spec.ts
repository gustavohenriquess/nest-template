import type { Mocked } from 'vitest';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { Permission } from '@/permissions/domain/entities/permission.entity';
import { Test, type TestingModule } from '@nestjs/testing';
import { ROLES_KEY } from '@/core/auth/decorators/roles.decorator';
import { PermissionResponseDto } from '@/permissions/interface/dto/permission.dto';
import { PermissionsController } from './permissions.controller';
import { CreatePermissionUseCase } from '@/permissions/application/use-cases/create-permission.use-case';
import { GetPermissionsUseCase } from '@/permissions/application/use-cases/get-permissions.use-case';
import { GetPermissionUseCase } from '@/permissions/application/use-cases/get-permission.use-case';
import { UpdatePermissionUseCase } from '@/permissions/application/use-cases/update-permission.use-case';
import { DeletePermissionUseCase } from '@/permissions/application/use-cases/delete-permission.use-case';

describe('PermissionsController', () => {
  let controller: PermissionsController;
  let createUseCase: Mocked<Pick<CreatePermissionUseCase, 'execute'>>;
  let getListUseCase: Mocked<Pick<GetPermissionsUseCase, 'execute'>>;
  let getOneUseCase: Mocked<Pick<GetPermissionUseCase, 'execute'>>;
  let updateUseCase: Mocked<Pick<UpdatePermissionUseCase, 'execute'>>;
  let deleteUseCase: Mocked<Pick<DeletePermissionUseCase, 'execute'>>;

  beforeEach(async () => {
    createUseCase = { execute: vi.fn() };
    getListUseCase = { execute: vi.fn() };
    getOneUseCase = { execute: vi.fn() };
    updateUseCase = { execute: vi.fn() };
    deleteUseCase = { execute: vi.fn() };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [PermissionsController],
      providers: [
        { provide: CreatePermissionUseCase, useValue: createUseCase },
        { provide: GetPermissionsUseCase, useValue: getListUseCase },
        { provide: GetPermissionUseCase, useValue: getOneUseCase },
        { provide: UpdatePermissionUseCase, useValue: updateUseCase },
        { provide: DeletePermissionUseCase, useValue: deleteUseCase },
      ],
    }).compile();

    controller = module.get<PermissionsController>(PermissionsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('should require ADMIN role at controller level', () => {
    const roles = Reflect.getMetadata(
      ROLES_KEY,
      PermissionsController,
    ) as string[];
    expect(roles).toEqual(['ADMIN']);
  });

  it('should create a permission', async () => {
    createUseCase.execute.mockResolvedValue(
      Permission.create({ name: 'admin' }, new UniqueEntityId('1')),
    );
    const result = await controller.create({ name: 'admin' });
    expect(result.id.toString()).toBe('1');
    expect(createUseCase.execute).toHaveBeenCalledWith({ name: 'admin' });
  });

  it('should get permissions', async () => {
    getListUseCase.execute.mockResolvedValue({
      items: [Permission.create({ name: 'Test' }, new UniqueEntityId('1'))],
      total: 11,
    });
    const result = await controller.findAll({
      page: 1,
      limit: 10,
      sortBy: 'name',
      sortOrder: 'asc',
    });
    expect(result.data[0]).toBeInstanceOf(PermissionResponseDto);
    expect(result.meta.pagination).toMatchObject({ total: 11, totalPages: 2 });
    expect(getListUseCase.execute).toHaveBeenCalledWith(1, 10, {
      sortBy: 'name',
      sortOrder: 'asc',
    });
  });

  it('should get one permission', async () => {
    getOneUseCase.execute.mockResolvedValue(
      Permission.create({ name: 'admin' }, new UniqueEntityId('1')),
    );
    const result = await controller.findOne({ id: '1' });
    expect(result.id.toString()).toBe('1');
    expect(getOneUseCase.execute).toHaveBeenCalledWith('1');
  });

  it('should update a permission', async () => {
    updateUseCase.execute.mockResolvedValue(
      Permission.create({ name: 'admin_updated' }, new UniqueEntityId('1')),
    );
    const result = await controller.update(
      { id: '1' },
      { name: 'admin_updated' },
    );
    expect(result.name).toBe('admin_updated');
    expect(updateUseCase.execute).toHaveBeenCalledWith('1', {
      name: 'admin_updated',
    });
  });

  it('should delete a permission', async () => {
    deleteUseCase.execute.mockResolvedValue(undefined);
    await controller.remove({ id: '1' });
    expect(deleteUseCase.execute).toHaveBeenCalledWith('1');
  });
});
