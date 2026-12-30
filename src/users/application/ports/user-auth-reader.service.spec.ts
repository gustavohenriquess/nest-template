import type { UserRepository } from '@/users/domain/repositories/user.repository';
import { UserAuthReaderService } from './user-auth-reader.service';

describe('UserAuthReaderService', () => {
  const findWithRolesAndPermissions = vi.fn();
  const reader = new UserAuthReaderService({
    findWithRolesAndPermissions,
  } as unknown as UserRepository);

  beforeEach(() => findWithRolesAndPermissions.mockReset());

  it('should look the login user up by email', async () => {
    findWithRolesAndPermissions.mockResolvedValue(null);

    await expect(reader.findForLogin('a@b.c')).resolves.toBeNull();
    expect(findWithRolesAndPermissions).toHaveBeenCalledWith({
      email: 'a@b.c',
    });
  });

  it('should look the login user up by the normalized email', async () => {
    findWithRolesAndPermissions.mockResolvedValue(null);

    await reader.findForLogin(' A@B.C ');
    expect(findWithRolesAndPermissions).toHaveBeenCalledWith({
      email: 'a@b.c',
    });
  });

  it('should look the refresh user up by id', async () => {
    findWithRolesAndPermissions.mockResolvedValue(null);

    await expect(reader.findForRefresh('user-1')).resolves.toBeNull();
    expect(findWithRolesAndPermissions).toHaveBeenCalledWith({
      id: 'user-1',
    });
  });
});
