import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { Role, type RoleProps } from './role.entity';

describe('Role', () => {
  it('should copy only known fields from the input', () => {
    const role = Role.create({
      name: 'EDITOR',
      description: 'Edits content',
      permissionIds: ['p-1'],
    } as RoleProps);

    expect(role.name).toBe('EDITOR');
    expect(role.description).toBe('Edits content');
    expect(role.permissions).toBeUndefined();
    expect(Object.keys(role['props'])).not.toContain('permissionIds');
  });

  it('should keep the given id', () => {
    const id = new UniqueEntityId('role-1');
    expect(Role.create({ name: 'ADMIN' }, id).id).toBe(id);
  });
});
