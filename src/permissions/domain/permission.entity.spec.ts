import { Permission } from './permission.entity';

describe('Permission', () => {
  it('should copy only known fields from the input', () => {
    const permission = new Permission({
      name: 'users:read',
      roles: [],
    } as Partial<Permission>);

    expect(permission.name).toBe('users:read');
    expect(permission).not.toHaveProperty('roles');
  });
});
