import type { UserRepository } from '@/users/domain/repositories/user.repository';
import { UserStatus } from '@/users/domain/entities/user.entity';
import { UserProvisionerService } from './user-provisioner.service';

describe('UserProvisionerService', () => {
  it('should create an active user without password or roles, with the identity', async () => {
    const createWithExternalIdentity = vi.fn((user: unknown) => user as never);
    const provisioner = new UserProvisionerService({
      createWithExternalIdentity,
    } as unknown as UserRepository);
    const identity = {
      provider: 'google',
      subject: 'sub-1',
      email: 'a@b.c',
      tenantId: null,
    };

    const user = await provisioner.createWithExternalIdentity({
      name: 'Ana',
      email: ' A@B.C ',
      emailVerified: false,
      identity,
    });

    expect(user.email).toBe('a@b.c');
    expect(user.name).toBe('Ana');
    expect(user.status).toBe(UserStatus.ACTIVE);
    expect(user.password).toBeUndefined();
    expect(user.roles).toBeUndefined();
    expect(user.permissions).toBeUndefined();
    expect(user.emailVerifiedAt).toBeNull();
    expect(createWithExternalIdentity).toHaveBeenCalledWith(user, identity);

    // D-13: an e-mail the provider proved counts as verified
    const verified = await provisioner.createWithExternalIdentity({
      name: 'Ana',
      email: 'a@b.c',
      emailVerified: true,
      identity,
    });
    expect(verified.emailVerifiedAt).toBeInstanceOf(Date);
  });
});
