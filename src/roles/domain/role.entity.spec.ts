import { Role } from './role.entity';

describe('Role', () => {
  it('should copy only known fields from the input', () => {
    const role = new Role({
      name: 'EDITOR',
      description: 'Edits content',
      permissionIds: ['p-1'],
    } as Partial<Role>);

    expect(role.name).toBe('EDITOR');
    expect(role.description).toBe('Edits content');
    expect(role).not.toHaveProperty('permissionIds');
  });
});
