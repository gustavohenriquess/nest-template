import type { Mocked } from 'vitest';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import {
  type CreateUserProps,
  User as UserEntity,
  UserStatus as UserStatusEnum,
} from '@/users/domain/entities/user.entity';
import { Test, type TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import type { UserSession } from '@/core/auth/interfaces/user-session.interface';
import { CreateUserUseCase } from '@/users/application/use-cases/create-user.use-case';
import { GetUsersUseCase } from '@/users/application/use-cases/get-users.use-case';
import { GetUserUseCase } from '@/users/application/use-cases/get-user.use-case';
import { UpdateUserUseCase } from '@/users/application/use-cases/update-user.use-case';
import { DeleteUserUseCase } from '@/users/application/use-cases/delete-user.use-case';
import { UserResponseDto } from '@/users/interface/dto/user.dto';
import { UsersController } from './users.controller';

// A User with defaults for the fields a test does not care about
const testUser = ({
  id = 'user-1',
  ...props
}: Partial<CreateUserProps> & { id?: string } = {}) =>
  UserEntity.create(
    {
      name: 'Test',
      email: 'test@test.com',
      status: UserStatusEnum.ACTIVE,
      ...props,
    },
    new UniqueEntityId(id),
  );

describe('UsersController', () => {
  let controller: UsersController;
  let createUseCase: Mocked<Pick<CreateUserUseCase, 'execute'>>;
  let getUsersUseCase: Mocked<Pick<GetUsersUseCase, 'execute'>>;
  let getUserUseCase: Mocked<Pick<GetUserUseCase, 'execute'>>;
  let updateUserUseCase: Mocked<Pick<UpdateUserUseCase, 'execute'>>;
  let deleteUserUseCase: Mocked<Pick<DeleteUserUseCase, 'execute'>>;

  beforeEach(async () => {
    createUseCase = { execute: vi.fn() };
    getUsersUseCase = { execute: vi.fn() };
    getUserUseCase = { execute: vi.fn() };
    updateUserUseCase = { execute: vi.fn() };
    deleteUserUseCase = { execute: vi.fn() };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        { provide: CreateUserUseCase, useValue: createUseCase },
        { provide: GetUsersUseCase, useValue: getUsersUseCase },
        { provide: GetUserUseCase, useValue: getUserUseCase },
        { provide: UpdateUserUseCase, useValue: updateUserUseCase },
        { provide: DeleteUserUseCase, useValue: deleteUserUseCase },
        {
          provide: ConfigService,
          useValue: { get: vi.fn().mockReturnValue('production') },
        },
      ],
    }).compile();

    controller = module.get<UsersController>(UsersController);
  });

  it('should call create use case', async () => {
    const dto = { name: 'Test', email: 'test@test.com', password: 'pass' };
    createUseCase.execute.mockResolvedValue(testUser({ id: '1' }));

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
      items: [testUser({ id: '1', name: 'Test', password: 'hash' })],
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
    getUserUseCase.execute.mockResolvedValue(testUser({ id: '1' }));

    await controller.findOne({ id: '1' });
    expect(getUserUseCase.execute).toHaveBeenCalledWith('1');
  });

  describe('update', () => {
    const caller = (sub: string) => ({ sub }) as UserSession;
    let res: { clearCookie: ReturnType<typeof vi.fn> };

    beforeEach(() => {
      res = { clearCookie: vi.fn() };
      updateUserUseCase.execute.mockResolvedValue(testUser({ id: '1' }));
    });

    it('should call update use case', async () => {
      const dto = { name: 'New' };

      await controller.update(
        { id: '1' },
        dto,
        caller('1'),
        res as unknown as Response,
      );
      expect(updateUserUseCase.execute).toHaveBeenCalledWith('1', dto);
      expect(res.clearCookie).not.toHaveBeenCalled();
    });

    // Every session of the caller is revoked, as on logout
    it('should clear the auth cookies when callers change their own password', async () => {
      await controller.update(
        { id: '1' },
        { password: 'new-password' },
        caller('1'),
        res as unknown as Response,
      );

      const options = { httpOnly: true, secure: true, sameSite: 'lax' };
      expect(res.clearCookie.mock.calls).toEqual([
        ['accessToken', options],
        ['refreshToken', { ...options, path: '/api/v1/auth' }],
        ['refreshToken', { ...options, path: '/' }],
      ]);
    });

    it("should keep the cookies when an admin changes another user's password", async () => {
      await controller.update(
        { id: '1' },
        { password: 'new-password' },
        caller('admin'),
        res as unknown as Response,
      );

      expect(res.clearCookie).not.toHaveBeenCalled();
    });
  });

  it('should call delete use case', async () => {
    deleteUserUseCase.execute.mockResolvedValue(undefined);

    await controller.remove({ id: '1' });
    expect(deleteUserUseCase.execute).toHaveBeenCalledWith('1');
  });
});
