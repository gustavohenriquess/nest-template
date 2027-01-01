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
  let userRepository: Pick<Mocked<UserRepository>, 'findActiveByRoleOrEmail'>;
  let passwordHasher: Mocked<PasswordHasher>;
  let check: DefaultAdminPasswordCheck;

  const admin = (email = 'admin@admin.com', password = 'argon2-hash') =>
    User.create(
      { name: 'Administrator', email, password, status: UserStatus.ACTIVE },
      new UniqueEntityId(email),
    );

  beforeEach(() => {
    userRepository = { findActiveByRoleOrEmail: vi.fn() };
    passwordHasher = {
      hash: vi.fn(),
      verify: vi.fn(),
      needsRehash: vi.fn(),
      runInQueue: vi.fn(),
    };
    check = new DefaultAdminPasswordCheck(
      userRepository as unknown as UserRepository,
      passwordHasher,
    );
  });

  it.each([['production'], [undefined]])(
    'should refuse to start with NODE_ENV %p while the seed admin has admin123',
    async (nodeEnv) => {
      bootEnv.nodeEnv = nodeEnv;
      userRepository.findActiveByRoleOrEmail.mockResolvedValue([admin()]);
      passwordHasher.verify.mockResolvedValue(true);

      await expect(check.onApplicationBootstrap()).rejects.toThrow(
        'Refusing to start in production: admin@admin.com still has the seed default password',
      );
      expect(userRepository.findActiveByRoleOrEmail).toHaveBeenCalledWith(
        'ADMIN',
        'admin@admin.com',
      );
      expect(passwordHasher.verify).toHaveBeenCalledWith(
        'argon2-hash',
        'admin123',
      );
    },
  );

  // The seed admin renamed, or another ADMIN given the seed password
  it('should refuse to start while any admin has admin123', async () => {
    bootEnv.nodeEnv = 'production';
    userRepository.findActiveByRoleOrEmail.mockResolvedValue([
      admin('admin@admin.com', 'strong-hash'),
      admin('renamed@example.com', 'seed-hash'),
    ]);
    passwordHasher.verify.mockImplementation((hash) =>
      Promise.resolve(hash === 'seed-hash'),
    );

    await expect(check.onApplicationBootstrap()).rejects.toThrow(
      'Refusing to start in production: renamed@example.com still has the seed default password',
    );
  });

  it('should start when every admin has another password', async () => {
    bootEnv.nodeEnv = 'production';
    userRepository.findActiveByRoleOrEmail.mockResolvedValue([admin()]);
    passwordHasher.verify.mockResolvedValue(false);

    await expect(check.onApplicationBootstrap()).resolves.toBeUndefined();
  });

  it('should start when there is no active admin', async () => {
    bootEnv.nodeEnv = 'production';
    userRepository.findActiveByRoleOrEmail.mockResolvedValue([]);

    await expect(check.onApplicationBootstrap()).resolves.toBeUndefined();
    expect(passwordHasher.verify).not.toHaveBeenCalled();
  });

  it.each([['development'], ['test']])(
    'should skip the check with NODE_ENV %s',
    async (nodeEnv) => {
      bootEnv.nodeEnv = nodeEnv;

      await check.onApplicationBootstrap();

      expect(userRepository.findActiveByRoleOrEmail).not.toHaveBeenCalled();
    },
  );
});
