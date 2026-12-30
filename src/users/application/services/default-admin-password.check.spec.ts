/* eslint-disable @typescript-eslint/unbound-method */
import type { Mocked } from 'vitest';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { User, UserStatus } from '@/users/domain/entities/user.entity';
import type { PasswordHasher } from '@/users/domain/password-hasher';
import type { UserRepository } from '@/users/domain/repositories/user.repository';
import { DefaultAdminPasswordCheck } from './default-admin-password.check';

describe('DefaultAdminPasswordCheck', () => {
  let userRepository: Pick<
    Mocked<UserRepository>,
    'findWithRolesAndPermissions'
  >;
  let passwordHasher: Mocked<PasswordHasher>;
  let check: DefaultAdminPasswordCheck;

  const admin = (status = UserStatus.ACTIVE) =>
    User.create(
      {
        name: 'Administrator',
        email: 'admin@admin.com',
        password: 'argon2-hash',
        status,
      },
      new UniqueEntityId('admin-1'),
    );

  beforeEach(() => {
    vi.unstubAllEnvs();
    userRepository = { findWithRolesAndPermissions: vi.fn() };
    passwordHasher = { hash: vi.fn(), verify: vi.fn() };
    check = new DefaultAdminPasswordCheck(
      userRepository as unknown as UserRepository,
      passwordHasher,
    );
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it.each([['production'], [undefined]])(
    'should refuse to start with NODE_ENV %p while the seed admin has admin123',
    async (nodeEnv) => {
      vi.stubEnv('NODE_ENV', nodeEnv);
      userRepository.findWithRolesAndPermissions.mockResolvedValue(admin());
      passwordHasher.verify.mockResolvedValue(true);

      await expect(check.onApplicationBootstrap()).rejects.toThrow(
        'Refusing to start in production: admin@admin.com still has the seed default password',
      );
      expect(userRepository.findWithRolesAndPermissions).toHaveBeenCalledWith({
        email: 'admin@admin.com',
      });
      expect(passwordHasher.verify).toHaveBeenCalledWith(
        'argon2-hash',
        'admin123',
      );
    },
  );

  it('should start when the seed admin has another password', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    userRepository.findWithRolesAndPermissions.mockResolvedValue(admin());
    passwordHasher.verify.mockResolvedValue(false);

    await expect(check.onApplicationBootstrap()).resolves.toBeUndefined();
  });

  it('should start when the seed admin is missing or inactive', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    userRepository.findWithRolesAndPermissions.mockResolvedValueOnce(null);
    await expect(check.onApplicationBootstrap()).resolves.toBeUndefined();

    userRepository.findWithRolesAndPermissions.mockResolvedValueOnce(
      admin(UserStatus.INACTIVE),
    );
    await expect(check.onApplicationBootstrap()).resolves.toBeUndefined();
    expect(passwordHasher.verify).not.toHaveBeenCalled();
  });

  it.each([['development'], ['test']])(
    'should skip the check with NODE_ENV %s',
    async (nodeEnv) => {
      vi.stubEnv('NODE_ENV', nodeEnv);

      await check.onApplicationBootstrap();

      expect(userRepository.findWithRolesAndPermissions).not.toHaveBeenCalled();
    },
  );
});
