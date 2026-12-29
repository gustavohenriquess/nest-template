/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import { UserResponseDto } from '@/users/interface/dto/user.dto';
import { UsersController } from './users.controller';

describe('UsersController', () => {
  let controller: UsersController;
  let createUseCase: any;
  let getUsersUseCase: any;
  let getUserUseCase: any;
  let updateUserUseCase: any;
  let deleteUserUseCase: any;

  beforeEach(() => {
    createUseCase = { execute: jest.fn() };
    getUsersUseCase = { execute: jest.fn() };
    getUserUseCase = { execute: jest.fn() };
    updateUserUseCase = { execute: jest.fn() };
    deleteUserUseCase = { execute: jest.fn() };

    controller = new UsersController(
      createUseCase,
      getUsersUseCase,
      getUserUseCase,
      updateUserUseCase,
      deleteUserUseCase,
    );
  });

  it('should call create use case', async () => {
    const dto = { name: 'Test', email: 'test@test.com', password: 'pass' };
    createUseCase.execute.mockResolvedValue({ id: '1' });

    await controller.create(dto);
    expect(createUseCase.execute).toHaveBeenCalledWith(dto);
  });

  it('should call get users use case', async () => {
    const dto = {
      page: 1,
      limit: 10,
      sortBy: 'email' as const,
      sortOrder: 'asc' as const,
    };
    getUsersUseCase.execute.mockResolvedValue({
      items: [{ id: '1', name: 'Test', password: 'hash' }],
      total: 11,
    });

    const result = await controller.findAll(dto);
    expect(result.data[0]).toBeInstanceOf(UserResponseDto);
    expect(result.data[0]).not.toHaveProperty('password');
    expect(result.meta.pagination).toMatchObject({ total: 11, totalPages: 2 });
    expect(getUsersUseCase.execute).toHaveBeenCalledWith(1, 10, {
      sortBy: 'email',
      sortOrder: 'asc',
    });
  });

  it('should call get user use case', async () => {
    getUserUseCase.execute.mockResolvedValue({ id: '1' });

    await controller.findOne({ id: '1' });
    expect(getUserUseCase.execute).toHaveBeenCalledWith('1');
  });

  it('should call update use case', async () => {
    const dto = { name: 'New' };
    updateUserUseCase.execute.mockResolvedValue({ id: '1' });

    await controller.update({ id: '1' }, dto);
    expect(updateUserUseCase.execute).toHaveBeenCalledWith('1', dto);
  });

  it('should call delete use case', async () => {
    deleteUserUseCase.execute.mockResolvedValue(undefined);

    await controller.remove({ id: '1' });
    expect(deleteUserUseCase.execute).toHaveBeenCalledWith('1');
  });
});
