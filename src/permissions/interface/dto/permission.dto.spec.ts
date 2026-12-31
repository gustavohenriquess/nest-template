import {
  CreatePermissionSchema,
  PermissionResponseDto,
  UpdatePermissionSchema,
} from './permission.dto';
import { Permission } from '@/permissions/domain/entities/permission.entity';

describe('PermissionResponseDto', () => {
  it('should construct correctly', () => {
    const permission = Permission.create({
      name: 'users:read',
      description: 'Read users',
    });
    const dto = new PermissionResponseDto(permission);
    expect(dto.name).toBe('users:read');
    expect(dto.description).toBe('Read users');
  });

  it('should default a missing description to null', () => {
    const dto = new PermissionResponseDto(
      Permission.create({ name: 'users:read' }),
    );
    expect(dto.description).toBeNull();
  });
});

describe('CreatePermissionSchema', () => {
  it('accepts a valid permission with a null description', () => {
    expect(
      CreatePermissionSchema.parse({ name: 'users:read', description: null }),
    ).toEqual({ name: 'users:read', description: null });
  });

  it.each([
    ['a name shorter than 3 characters', { name: 'ab' }],
    ['a name longer than 255 characters', { name: 'a'.repeat(256) }],
    ['a missing name', {}],
    ['a non-string description', { name: 'users:read', description: 1 }],
  ])('rejects %s', (_case, input) => {
    expect(CreatePermissionSchema.safeParse(input).success).toBe(false);
  });
});

describe('UpdatePermissionSchema', () => {
  it('accepts an empty body and still validates the fields it gets', () => {
    expect(UpdatePermissionSchema.parse({})).toEqual({});
    expect(UpdatePermissionSchema.safeParse({ name: 'ab' }).success).toBe(
      false,
    );
  });
});
