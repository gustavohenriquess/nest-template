/* eslint-disable @typescript-eslint/unbound-method */
import type { Mocked } from 'vitest';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { User, UserStatus } from '@/users/domain/entities/user.entity';
import type { PasswordHasher } from '@/users/domain/password-hasher';
import type { UserRepository } from '@/users/domain/repositories/user.repository';
import { DefaultAdminPasswordCheck } from './default-admin-password.check';

// NODE_ENV as captured at boot, before ConfigModule fills in its default
const bootEnv = vi.hoisted(() => ({
  nodeEnv: undefined as string | undefined,
}));
vi.mock('@/core/config/boot-node-env', () => ({
  get BOOT_NODE_ENV() {
    return bootEnv.nodeEnv;
  },
}));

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
    userRepository = { findWithRolesAndPermissions: vi.fn() };
    passwordHasher = { hash: vi.fn(), verify: vi.fn() };
    check = new DefaultAdminPasswordCheck(
      userRepository as unknown as UserRepository,
      passwordHasher,
    );
  });

  it.each([['production'], [undefined]])(
    'should refuse to start with NODE_ENV %p while the seed admin has admin123',
    async (nodeEnv) => {
      bootEnv.nodeEnv = nodeEnv;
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
    bootEnv.nodeEnv = 'production';
    userRepository.findWithRolesAndPermissions.mockResolvedValue(admin());
    passwordHasher.verify.mockResolvedValue(false);

    await expect(check.onApplicationBootstrap()).resolves.toBeUndefined();
  });

  it('should start when the seed admin is missing or inactive', async () => {
    bootEnv.nodeEnv = 'production';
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
      bootEnv.nodeEnv = nodeEnv;

      await check.onApplicationBootstrap();

      expect(userRepository.findWithRolesAndPermissions).not.toHaveBeenCalled();
    },
  );
});
