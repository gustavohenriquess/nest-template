/* eslint-disable @typescript-eslint/unbound-method */
import type { Mocked } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { ConflictError } from '@/core/errors/domain.error';
import { User, UserStatus } from '@/users/domain/entities/user.entity';
import type { UserAuthReader } from '@/users/application/ports/user-auth-reader.port';
import type { UserProvisioner } from '@/users/application/ports/user-provisioner.port';
import type { ExternalIdentityRepository } from '@/auth/domain/repositories';
import type { SessionOpenerService } from '@/auth/application/services/session-opener.service';
import {
  type OidcLoginError,
  type VerifiedExternalIdentity,
} from '@/auth/domain/oidc';
import { OidcLoginUseCase } from './oidc-login.use-case';

const user = (id: string, status = UserStatus.ACTIVE, password?: string) =>
  User.create(
    { name: 'Ana', email: 'ana@example.com', status, password },
    new UniqueEntityId(id),
  );

const identity = (
  extra: Partial<VerifiedExternalIdentity> = {},
): VerifiedExternalIdentity => ({
  provider: 'google',
  subject: 'sub-1',
  email: 'ana@example.com',
  emailVerified: true,
  name: 'Ana',
  tenantId: null,
  trustsEmail: true,
  ...extra,
});
const identityData = {
  provider: 'google',
  subject: 'sub-1',
  email: 'ana@example.com',
  tenantId: null,
};
const tokens = {
  accessToken: 'at',
  refreshToken: 'rt',
  accessTokenExpiresAt: new Date(),
  refreshTokenExpiresAt: new Date(),
};
const metadata = { ipAddress: '1.2.3.4', userAgent: 'UA' };

describe('OidcLoginUseCase', () => {
  let identities: Mocked<ExternalIdentityRepository>;
  let userReader: Mocked<UserAuthReader>;
  let provisioner: Mocked<UserProvisioner>;
  let sessionOpener: Mocked<Pick<SessionOpenerService, 'open'>>;
  let flags: Record<string, unknown>;
  let useCase: OidcLoginUseCase;

  const reasonOf = (promise: Promise<unknown>) =>
    promise.then(
      () => null,
      (error: OidcLoginError) => [error.reason, error.userId],
    );

  beforeEach(() => {
    identities = {
      findUserId: vi.fn(),
      findByUser: vi.fn().mockResolvedValue([]),
      remove: vi.fn(),
      link: vi.fn(),
    };
    userReader = { findForLogin: vi.fn(), findForRefresh: vi.fn() };
    provisioner = { createWithExternalIdentity: vi.fn() };
    sessionOpener = { open: vi.fn().mockResolvedValue(tokens) };
    flags = { OIDC_LINK_BY_EMAIL: true };
    useCase = new OidcLoginUseCase(
      identities,
      userReader,
      provisioner,
      sessionOpener as unknown as SessionOpenerService,
      { get: (key: string) => flags[key] } as unknown as ConfigService,
    );
  });

  it('should log the user of a known identity in, whatever the e-mail now', async () => {
    const known = user('user-1');
    identities.findUserId.mockResolvedValue('user-1');
    userReader.findForRefresh.mockResolvedValue(known);

    await expect(
      useCase.execute(
        identity({ email: null, emailVerified: false }),
        metadata,
      ),
    ).resolves.toBe(tokens);
    expect(identities.findUserId).toHaveBeenCalledWith('google', 'sub-1');
    expect(sessionOpener.open).toHaveBeenCalledWith(known, metadata);
    expect(identities.link).not.toHaveBeenCalled();
    expect(provisioner.createWithExternalIdentity).not.toHaveBeenCalled();
  });

  it('should link a first login to the user with the same verified e-mail', async () => {
    const existing = user('user-2', UserStatus.ACTIVE, 'hash');
    identities.findUserId.mockResolvedValue(null);
    userReader.findForLogin.mockResolvedValue(existing);

    await useCase.execute(identity());

    expect(userReader.findForLogin).toHaveBeenCalledWith('ana@example.com');
    expect(identities.link).toHaveBeenCalledWith('user-2', identityData);
    expect(sessionOpener.open).toHaveBeenCalledWith(existing, undefined);
  });

  it('should link to an account without password that a vouching identity created', async () => {
    identities.findUserId.mockResolvedValue(null);
    userReader.findForLogin.mockResolvedValue(user('user-10'));
    identities.findByUser.mockResolvedValue([
      { provider: 'microsoft', email: 'ana@example.com' },
      { provider: 'google', email: 'ana@gmail.com' },
    ]);

    await useCase.execute(identity());

    expect(identities.findByUser).toHaveBeenCalledWith('user-10');
    expect(identities.link).toHaveBeenCalledWith('user-10', identityData);
  });

  it('should link to an account without password nor identities, as one an admin created', async () => {
    identities.findUserId.mockResolvedValue(null);
    userReader.findForLogin.mockResolvedValue(user('user-12'));

    await useCase.execute(identity());

    expect(identities.link).toHaveBeenCalledWith('user-12', identityData);
  });

  // Pre-account takeover through identities that never proved the e-mail:
  // Entra ID, or a Google consumer account on a company address
  it.each([
    [[{ provider: 'microsoft', email: 'ana@example.com' }]],
    [[{ provider: 'google', email: 'ana@example.com' }]],
  ])(
    'should not hand the verified login to an account only %j created',
    async (owned) => {
      identities.findUserId.mockResolvedValue(null);
      userReader.findForLogin.mockResolvedValue(user('user-11'));
      identities.findByUser.mockResolvedValue(owned);

      expect(await reasonOf(useCase.execute(identity()))).toEqual([
        'account_not_found',
        null,
      ]);
      expect(identities.link).not.toHaveBeenCalled();
      expect(sessionOpener.open).not.toHaveBeenCalled();
    },
  );

  it('should treat an identity whose user is gone as unknown', async () => {
    identities.findUserId.mockResolvedValue('deleted');
    userReader.findForRefresh.mockResolvedValue(null);
    userReader.findForLogin.mockResolvedValue(null);
    provisioner.createWithExternalIdentity.mockResolvedValue(user('user-3'));

    await useCase.execute(identity());

    expect(provisioner.createWithExternalIdentity).toHaveBeenCalled();
  });

  it('should create the user with the name, or the local part of the e-mail', async () => {
    identities.findUserId.mockResolvedValue(null);
    userReader.findForLogin.mockResolvedValue(null);
    provisioner.createWithExternalIdentity.mockResolvedValue(user('user-4'));

    await useCase.execute(identity());
    await useCase.execute(identity({ name: null }));

    expect(provisioner.createWithExternalIdentity).toHaveBeenNthCalledWith(1, {
      name: 'Ana',
      email: 'ana@example.com',
      // A Google address outside Gmail is not proved (D-13)
      emailVerified: false,
      identity: identityData,
    });
    expect(provisioner.createWithExternalIdentity.mock.calls[1][0].name).toBe(
      'ana',
    );
  });

  // D-13: the new user's e-mail counts as verified only when the provider
  // proves it
  it.each([
    ['a verified Gmail address', identity({ email: 'ana@gmail.com' }), true],
    [
      'a verified Workspace address',
      identity({ provider: 'google-workspace' }),
      true,
    ],
    ['a verified Apple address', identity({ provider: 'apple' }), true],
    ['a Google address outside Gmail', identity({ trustsEmail: false }), false],
    [
      'an Entra ID e-mail',
      identity({
        provider: 'microsoft',
        emailVerified: false,
        trustsEmail: false,
      }),
      false,
    ],
  ])(
    'should store emailVerified for %s: %s',
    async (_case, login, verified) => {
      identities.findUserId.mockResolvedValue(null);
      userReader.findForLogin.mockResolvedValue(null);
      provisioner.createWithExternalIdentity.mockResolvedValue(user('user-13'));

      await useCase.execute(login);

      expect(
        provisioner.createWithExternalIdentity.mock.calls[0][0].emailVerified,
      ).toBe(verified);
    },
  );

  it('should not link by e-mail when OIDC_LINK_BY_EMAIL is off, nor for a provider that does not vouch for it', async () => {
    identities.findUserId.mockResolvedValue(null);
    provisioner.createWithExternalIdentity.mockResolvedValue(user('user-5'));

    flags.OIDC_LINK_BY_EMAIL = false;
    await useCase.execute(identity());
    flags.OIDC_LINK_BY_EMAIL = true;
    await useCase.execute(
      identity({
        provider: 'microsoft',
        emailVerified: false,
        trustsEmail: false,
        tenantId: 't',
      }),
    );

    expect(userReader.findForLogin).not.toHaveBeenCalled();
    expect(provisioner.createWithExternalIdentity).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['no e-mail', identity({ email: null })],
    ['an unverified e-mail', identity({ emailVerified: false })],
    // Not trusted for linking, still required to be verified
    [
      'an unverified e-mail outside Gmail',
      identity({ emailVerified: false, trustsEmail: false }),
    ],
    [
      'no e-mail from a provider that does not vouch for it',
      identity({ email: null, trustsEmail: false }),
    ],
  ])('should refuse a first login with %s', async (_case, unverified) => {
    identities.findUserId.mockResolvedValue(null);

    expect(await reasonOf(useCase.execute(unverified))).toEqual([
      'email_not_verified',
      null,
    ]);
    expect(identities.link).not.toHaveBeenCalled();
    expect(provisioner.createWithExternalIdentity).not.toHaveBeenCalled();
  });

  it('should use the identity a concurrent first login created', async () => {
    const winner = user('user-6');
    identities.findUserId
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce('user-6');
    userReader.findForLogin.mockResolvedValue(null);
    userReader.findForRefresh.mockResolvedValue(winner);
    provisioner.createWithExternalIdentity.mockRejectedValue(
      new ConflictError('taken'),
    );

    await useCase.execute(identity());

    expect(sessionOpener.open).toHaveBeenCalledWith(winner, undefined);
  });

  it('should refuse with account_not_found when the e-mail or provider is taken by an account it may not join', async () => {
    identities.findUserId.mockResolvedValue(null);
    userReader.findForLogin.mockResolvedValue(
      user('user-7', UserStatus.ACTIVE, 'hash'),
    );
    identities.link.mockRejectedValue(new ConflictError('taken'));

    expect(await reasonOf(useCase.execute(identity()))).toEqual([
      'account_not_found',
      null,
    ]);
  });

  it('should rethrow an unexpected error', async () => {
    const error = new Error('db down');
    identities.findUserId.mockResolvedValue(null);
    userReader.findForLogin.mockRejectedValue(error);

    await expect(useCase.execute(identity())).rejects.toBe(error);
  });

  it.each([UserStatus.INACTIVE, UserStatus.PENDING])(
    'should refuse a %s user without opening a session',
    async (status) => {
      identities.findUserId.mockResolvedValue('user-8');
      userReader.findForRefresh.mockResolvedValue(user('user-8', status));

      expect(await reasonOf(useCase.execute(identity()))).toEqual([
        'inactive_user',
        'user-8',
      ]);
      expect(sessionOpener.open).not.toHaveBeenCalled();
    },
  );

  it('should refuse a user deactivated while the session was opening', async () => {
    identities.findUserId.mockResolvedValue('user-9');
    userReader.findForRefresh.mockResolvedValue(user('user-9'));
    sessionOpener.open.mockResolvedValue(null);

    expect(await reasonOf(useCase.execute(identity()))).toEqual([
      'inactive_user',
      'user-9',
    ]);
  });
});
