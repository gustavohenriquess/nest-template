import { Permission } from '@/permissions/domain/entities/permission.entity';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import {
  CreateRoleSchema,
  RoleResponseDto,
  UpdateRoleSchema,
} from './role.dto';
import { Role } from '@/roles/domain/entities/role.entity';
import { Test } from '@nestjs/testing';
import { Controller, Get } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';

import { ApiResponse } from '@nestjs/swagger';

describe('RoleResponseDto', () => {
  it('should construct with permissions', () => {
    const role = Role.create({
      name: 'ADMIN',
      permissions: [
        Permission.create({ name: 'test' }, new UniqueEntityId('1')),
      ],
    });
    const dto = new RoleResponseDto(role);
    expect(dto.permissions).toBeDefined();
  });

  it('should construct without permissions', () => {
    const role = Role.create({ name: 'ADMIN' });
    const dto = new RoleResponseDto(role);
    expect(dto.permissions).toBeUndefined();
  });

  it('should evaluate Swagger metadata to cover the arrow function', async () => {
    @Controller('dummy')
    class DummyController {
      @Get()
      @ApiResponse({ type: RoleResponseDto })
      getRole(): RoleResponseDto {
        return new RoleResponseDto(
          Role.create({ name: 'ADMIN' }, new UniqueEntityId('1')),
        );
      }
    }

    const moduleRef = await Test.createTestingModule({
      controllers: [DummyController],
    }).compile();

    const app = moduleRef.createNestApplication();
    const options = new DocumentBuilder().build();
    const document = SwaggerModule.createDocument(app, options, {
      extraModels: [RoleResponseDto],
    });

    expect(document.components?.schemas?.RoleResponseDto).toBeDefined();
    await app.close();
  });
});

describe('CreateRoleSchema', () => {
  const permissionId = '6f1c2b8e-4a3d-4e5f-9a7b-1c2d3e4f5a6b';

  it('accepts a valid role with permissions and a null description', () => {
    expect(
      CreateRoleSchema.parse({
        name: 'EDITOR',
        description: null,
        permissionIds: [permissionId],
      }),
    ).toEqual({
      name: 'EDITOR',
      description: null,
      permissionIds: [permissionId],
    });
  });

  it.each([
    ['a name shorter than 3 characters', { name: 'AB' }],
    ['a name longer than 255 characters', { name: 'A'.repeat(256) }],
    ['a missing name', {}],
    ['a non-UUID permission id', { name: 'EDITOR', permissionIds: ['nope'] }],
  ])('rejects %s', (_case, input) => {
    expect(CreateRoleSchema.safeParse(input).success).toBe(false);
  });
});

describe('UpdateRoleSchema', () => {
  it('accepts an empty body and still validates the fields it gets', () => {
    expect(UpdateRoleSchema.parse({})).toEqual({});
    expect(UpdateRoleSchema.safeParse({ name: 'AB' }).success).toBe(false);
  });
});
