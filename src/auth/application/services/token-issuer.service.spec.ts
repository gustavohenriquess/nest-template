import { Role } from '@/roles/domain/entities/role.entity';
import { Permission } from '@/permissions/domain/entities/permission.entity';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import {
  type CreateUserProps,
  User as UserEntity,
  UserStatus as UserStatusEnum,
} from '@/users/domain/entities/user.entity';
import { type ConfigService } from '@nestjs/config';
import { type AccessTokenCodec } from '@/auth/application/ports/access-token-codec.port';
import { type AuthTokenTtl } from '@/auth/domain/auth-token-ttl';
import { type RefreshTokenRepository } from '@/auth/domain/repositories';
import { UserStatus } from '@/users/domain/entities/user.entity';
import { TokenIssuerService } from './token-issuer.service';

// A User with defaults for the fields a test does not care about
const testUser = ({
  id = 'user-1',
  ...props
}: Partial<CreateUserProps> & { id?: string } = {}) =>
  UserEntity.create(
    {
      name: 'Test',
      email: 'test@test.com',
      status: UserStatusEnum.ACTIVE,
      ...props,
    },
    new UniqueEntityId(id),
  );

describe('TokenIssuerService', () => {
  const tokenTtl: AuthTokenTtl = {
    accessTokenMs: 5 * 60 * 1000,
    refreshTokenMs: 2 * 60 * 60 * 1000,
  };

  const buildUser = () =>
    testUser({
      id: 'user-1',
      email: 'alice@example.com',
      name: 'Alice',
      status: UserStatus.ACTIVE,
      roles: [
        Role.create(
          {
            name: 'ADMIN',
            permissions: [
              Permission.create(
                Permission.create({ name: 'users:read' }),
                new UniqueEntityId('perm-1'),
              ),
            ],
          },
          new UniqueEntityId('role-1'),
        ),
      ],
      permissions: [
        Permission.create(
          Permission.create({ name: 'users:read' }),
          new UniqueEntityId('perm-1'),
        ),
        Permission.create(
          Permission.create({ name: 'users:write' }),
          new UniqueEntityId('perm-2'),
        ),
      ],
    });

  const createMocks = (config: Record<string, string | undefined> = {}) => {
    const signMock = vi
      .fn<(...args: [Record<string, unknown>]) => string>()
      .mockReturnValue('signed-jwt');
    const decodeMock = vi.fn().mockReturnValue({ exp: 2_000_000_000 });
    const jwtService = {
      sign: signMock,
      decode: decodeMock,
    } as unknown as AccessTokenCodec;

    const configService = {
      get: vi.fn((key: string) => config[key]),
    } as unknown as ConfigService;

    const createMock = vi.fn().mockResolvedValue(undefined);
    const refreshTokenRepository = {
      create: createMock,
    } as unknown as RefreshTokenRepository;

    return {
      jwtService,
      configService,
      refreshTokenRepository,
      signMock,
      decodeMock,
      createMock,
    };
  };

  it('sets flat roles and permissions claims by default', async () => {
    const {
      jwtService,
      configService,
      refreshTokenRepository,
      signMock,
      createMock,
    } = createMocks();

    const result = await new TokenIssuerService(
      jwtService,
      configService,
      refreshTokenRepository,
      tokenTtl,
    ).issue({
      user: buildUser(),
      sessionId: 'session-1',
    });

    expect(signMock).toHaveBeenCalledWith(
      expect.objectContaining({
        sub: 'user-1',
        email: 'alice@example.com',
        sid: 'session-1',
        roles: ['ADMIN'],
        permissions: ['users:read', 'users:write'],
      }),
    );
    expect(result.accessToken).toBe('signed-jwt');
    expect(result.accessTokenExpiresAt).toEqual(new Date(2_000_000_000 * 1000));
    expect(createMock).toHaveBeenCalledWith(
      expect.any(String),
      'user-1',
      result.jti,
      result.refreshTokenExpiresAt,
      'session-1',
    );
  });

  it('sets nested claim paths without overwriting sibling keys', async () => {
    const { jwtService, configService, refreshTokenRepository, signMock } =
      createMocks({
        AUTH_ROLES_CLAIM_PATH: 'auth.realm_access.roles',
        AUTH_PERMISSIONS_CLAIM_PATH: 'auth.permissions',
      });

    await new TokenIssuerService(
      jwtService,
      configService,
      refreshTokenRepository,
      tokenTtl,
    ).issue({
      user: buildUser(),
      sessionId: 'session-2',
    });

    expect(signMock).toHaveBeenCalledWith(
      expect.objectContaining({
        sub: 'user-1',
        auth: {
          realm_access: { roles: ['ADMIN'] },
          permissions: ['users:read', 'users:write'],
        },
      }),
    );
  });

  it('ignores unsafe prototype pollution claim paths', async () => {
    const { jwtService, configService, refreshTokenRepository, signMock } =
      createMocks({
        AUTH_ROLES_CLAIM_PATH: '__proto__.polluted',
        AUTH_PERMISSIONS_CLAIM_PATH: 'constructor.prototype.perms',
      });

    await new TokenIssuerService(
      jwtService,
      configService,
      refreshTokenRepository,
      tokenTtl,
    ).issue({
      user: buildUser(),
      sessionId: 'session-2',
    });

    const signedPayload = signMock.mock.calls[0][0];
    expect(Object.prototype).not.toHaveProperty('polluted');
    expect(Object.prototype).not.toHaveProperty('perms');
    expect(signedPayload).not.toHaveProperty('constructor.prototype.perms');
  });

  it('falls back to the configured access token TTL when exp is missing', async () => {
    const { jwtService, configService, refreshTokenRepository, decodeMock } =
      createMocks();
    decodeMock.mockReturnValue(null);

    const before = Date.now();
    const result = await new TokenIssuerService(
      jwtService,
      configService,
      refreshTokenRepository,
      tokenTtl,
    ).issue({
      user: testUser({ id: 'user-2', email: 'bob@example.com' }),
      sessionId: 'session-3',
    });
    const after = Date.now();

    expect(result.accessTokenExpiresAt.getTime()).toBeGreaterThanOrEqual(
      before + tokenTtl.accessTokenMs,
    );
    expect(result.accessTokenExpiresAt.getTime()).toBeLessThanOrEqual(
      after + tokenTtl.accessTokenMs,
    );
    expect(result.refreshTokenExpiresAt.getTime()).toBeGreaterThanOrEqual(
      before + tokenTtl.refreshTokenMs,
    );
    expect(result.refreshTokenExpiresAt.getTime()).toBeLessThanOrEqual(
      after + tokenTtl.refreshTokenMs,
    );
  });

  it('uses the given jti and persistToken instead of creating the token directly', async () => {
    const { jwtService, configService, refreshTokenRepository, createMock } =
      createMocks();
    const persistToken = vi.fn().mockResolvedValue(undefined);

    const result = await new TokenIssuerService(
      jwtService,
      configService,
      refreshTokenRepository,
      tokenTtl,
    ).issue({
      user: buildUser(),
      sessionId: 'session-4',
      jti: 'given-jti',
      persistToken,
    });

    expect(result.jti).toBe('given-jti');
    expect(createMock).not.toHaveBeenCalled();
    expect(persistToken).toHaveBeenCalledWith({
      tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/) as unknown,
      userId: 'user-1',
      sessionId: 'session-4',
      jti: 'given-jti',
      expiresAt: result.refreshTokenExpiresAt,
    });
  });

  it('propagates a persistence failure', async () => {
    const { jwtService, configService, refreshTokenRepository, createMock } =
      createMocks();
    createMock.mockRejectedValue(new Error('db down'));

    await expect(
      new TokenIssuerService(
        jwtService,
        configService,
        refreshTokenRepository,
        tokenTtl,
      ).issue({
        user: buildUser(),
        sessionId: 'session-5',
      }),
    ).rejects.toThrow('db down');
  });
});
