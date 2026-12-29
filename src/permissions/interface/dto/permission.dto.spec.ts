import {
  createPermissionSchema,
  PermissionResponseDto,
  updatePermissionSchema,
} from './permission.dto';
import { Permission } from '../../domain/entities/permission.entity';

describe('PermissionResponseDto', () => {
  it('should construct correctly', () => {
    const permission = new Permission({
      name: 'users:read',
      description: 'Read users',
    });
    const dto = new PermissionResponseDto(permission);
    expect(dto.name).toBe('users:read');
    expect(dto.description).toBe('Read users');
  });

  it('should default a missing description to null', () => {
    const dto = new PermissionResponseDto(
      new Permission({ name: 'users:read' }),
    );
    expect(dto.description).toBeNull();
  });
});

describe('createPermissionSchema', () => {
  it('accepts a valid permission with a null description', () => {
    expect(
      createPermissionSchema.parse({ name: 'users:read', description: null }),
    ).toEqual({ name: 'users:read', description: null });
  });

  it.each([
    ['a name shorter than 3 characters', { name: 'ab' }],
    ['a name longer than 255 characters', { name: 'a'.repeat(256) }],
    ['a missing name', {}],
    ['a non-string description', { name: 'users:read', description: 1 }],
  ])('rejects %s', (_case, input) => {
    expect(createPermissionSchema.safeParse(input).success).toBe(false);
  });
});

describe('updatePermissionSchema', () => {
  it('accepts an empty body and still validates the fields it gets', () => {
    expect(updatePermissionSchema.parse({})).toEqual({});
    expect(updatePermissionSchema.safeParse({ name: 'ab' }).success).toBe(
      false,
    );
  });
});
