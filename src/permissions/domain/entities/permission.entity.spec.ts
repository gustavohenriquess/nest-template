import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { Permission, type PermissionProps } from './permission.entity';

describe('Permission', () => {
  it('should copy only known fields from the input', () => {
    const permission = Permission.create({
      name: 'users:read',
      roles: [],
    } as PermissionProps);

    expect(permission.name).toBe('users:read');
    expect(permission).not.toHaveProperty('roles');
    expect(Object.keys(permission['props'])).not.toContain('roles');
  });

  it('should keep the given id and generate one otherwise', () => {
    const id = new UniqueEntityId('perm-1');

    expect(Permission.create({ name: 'a' }, id).id).toBe(id);
    expect(Permission.create({ name: 'a' }).id.toString()).toMatch(
      /^[0-9a-f-]{36}$/,
    );
  });
});
