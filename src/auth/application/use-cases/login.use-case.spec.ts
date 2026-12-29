import {
  type CreateUserProps,
  User as UserEntity,
  UserStatus as UserStatusEnum,
} from '@/users/domain/entities/user.entity';
/* eslint-disable @typescript-eslint/unbound-method, @typescript-eslint/no-unsafe-assignment */
import { Test, type TestingModule } from '@nestjs/testing';
import { AUTH_TOKEN_TTL } from '@/auth/domain/auth-token-ttl';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { TokenIssuerService } from '@/auth/application/services/token-issuer.service';
import {
  EVENT_PUBLISHER,
  type EventPublisher,
} from '@/core/events/event-publisher.port';
import { getLoggerToken, type PinoLogger } from 'nestjs-pino';
import { hashOpaqueToken } from '@/core/utils/opaque-token.helper';
import { LoginUseCase } from './login.use-case';
import {
  PASSWORD_HASHER,
  type PasswordHasher,
} from '@/users/domain/password-hasher';
import { UserStatus } from '@/users/domain/entities/user.entity';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '@/users/domain/repositories/user.repository';
import {
  REFRESH_TOKEN_REPOSITORY,
  type RefreshTokenRepository,
  SESSION_REPOSITORY,
  type SessionRepository,
} from '@/auth/domain/repositories';
import {
  BLACKLIST_REPOSITORY,
  type BlacklistRepository,
} from '@/auth/domain/repositories/blacklist.repository';
import { Session } from '@/auth/domain/entities/session.entity';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import {
  LOGIN_ATTEMPTED_EVENT,
  LoginAttemptedEvent,
} from '@/auth/domain/events';
import { UnauthorizedError, ForbiddenError } from '@/core/errors/domain.error';

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

describe('LoginUseCase', () => {
  let useCase: LoginUseCase;
  let userRepository: jest.Mocked<UserRepository>;
  let passwordHasher: jest.Mocked<PasswordHasher>;
  let refreshTokenRepository: jest.Mocked<RefreshTokenRepository>;
  let sessionRepository: jest.Mocked<SessionRepository>;
  let blacklistRepository: jest.Mocked<BlacklistRepository>;
  let jwtService: jest.Mocked<JwtService>;
  let configService: jest.Mocked<ConfigService>;
  let eventPublisher: jest.Mocked<EventPublisher>;
  let logger: jest.Mocked<PinoLogger>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        {
          provide: AUTH_TOKEN_TTL,
          useValue: {
            accessTokenMs: 15 * 60 * 1000,
            refreshTokenMs: 7 * 24 * 60 * 60 * 1000,
          },
        },
        TokenIssuerService,
        LoginUseCase,
        {
          provide: USER_REPOSITORY,
          useValue: {
            findWithRolesAndPermissions: jest.fn(),
          },
        },
        {
          provide: PASSWORD_HASHER,
          useValue: { hash: jest.fn(), verify: jest.fn() },
        },
        {
          provide: REFRESH_TOKEN_REPOSITORY,
          useValue: {
            create: jest.fn(),
            findByToken: jest.fn(),
            rotate: jest.fn(),
            revoke: jest.fn(),
            revokeByJti: jest.fn(),
            revokeBySessionId: jest.fn(),
            revokeBySessionIds: jest.fn(),
            revokeAllForUser: jest.fn(),
          },
        },
        {
          provide: SESSION_REPOSITORY,
          useValue: {
            create: jest.fn(),
            findById: jest.fn(),
            findActiveByUserId: jest.fn(),
            updateActivity: jest.fn(),
            revoke: jest.fn(),
            revokeByCurrentJti: jest.fn(),
            revokeMany: jest.fn(),
            revokeAllForUser: jest.fn(),
          },
        },
        {
          provide: BLACKLIST_REPOSITORY,
          useValue: {
            isRevoked: jest.fn(),
            revoke: jest.fn(),
            revokeMany: jest.fn(),
          },
        },
        {
          provide: JwtService,
          useValue: {
            sign: jest.fn(),
            decode: jest.fn(),
          },
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn(),
          },
        },
        {
          provide: EVENT_PUBLISHER,
          useValue: {
            publish: jest.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: getLoggerToken(LoginUseCase.name),
          useValue: {
            info: jest.fn(),
            error: jest.fn(),
            warn: jest.fn(),
            debug: jest.fn(),
          },
        },
      ],
    }).compile();

    useCase = module.get<LoginUseCase>(LoginUseCase);
    userRepository = module.get(USER_REPOSITORY);
    passwordHasher = module.get(PASSWORD_HASHER);
    refreshTokenRepository = module.get(REFRESH_TOKEN_REPOSITORY);
    sessionRepository = module.get(SESSION_REPOSITORY);
    blacklistRepository = module.get(BLACKLIST_REPOSITORY);
    jwtService = module.get(JwtService);
    configService = module.get(ConfigService);
    eventPublisher = module.get(EVENT_PUBLISHER);
    logger = module.get(getLoggerToken(LoginUseCase.name));

    configService.get.mockImplementation((key: string) => {
      if (key === 'AUTH_ROLES_CLAIM_PATH') return 'roles';
      if (key === 'AUTH_PERMISSIONS_CLAIM_PATH') return 'permissions';
      return null;
    });

    sessionRepository.findActiveByUserId.mockResolvedValue([]);
    sessionRepository.create.mockImplementation((input) =>
      Promise.resolve(
        Session.create(
          {
            userId: input.userId,
            currentJti: input.currentJti,
            deviceName: input.deviceName,
            ipAddress: input.ipAddress,
            userAgent: input.userAgent,
            expiresAt: input.expiresAt,
          },
          new UniqueEntityId('session-id-1'),
        ),
      ),
    );
    blacklistRepository.revokeMany.mockResolvedValue(undefined);
    refreshTokenRepository.revokeBySessionIds.mockResolvedValue(undefined);
    sessionRepository.revokeMany.mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  const mockUserData = {
    id: 'user-id-1',
    email: 'test@example.com',
    password: 'hashed-password',
    status: UserStatus.ACTIVE,
    roles: [
      {
        name: 'ADMIN',
        permissions: [{ name: 'users:read' }, { name: 'users:write' }],
      },
    ],
    permissions: [{ name: 'posts:read' }],
  } as unknown as Parameters<typeof testUser>[0];
  const mockUser = testUser(mockUserData);

  const loginDto = {
    email: 'test@example.com',
    password: 'password123',
  };

  const metadata = {
    ipAddress: '192.168.1.10',
    userAgent: 'Mozilla/5.0',
  };

  it('should be defined', () => {
    expect(useCase).toBeDefined();
  });

  it('should login, add jti to JWT, create refresh token, emit SUCCESS event, and return both tokens', async () => {
    (userRepository.findWithRolesAndPermissions as jest.Mock).mockResolvedValue(
      mockUser,
    );
    passwordHasher.verify.mockResolvedValue(true);
    const expectedExp = Math.floor(Date.now() / 1000) + 900;
    jwtService.sign.mockReturnValue('mocked-jwt-token');
    jwtService.decode.mockReturnValue({ exp: expectedExp });
    refreshTokenRepository.create.mockResolvedValue(undefined);

    const before = Date.now();
    const result = await useCase.execute(loginDto, metadata);
    const after = Date.now();

    expect(result.accessToken).toBe('mocked-jwt-token');
    expect(result.refreshToken).toMatch(/^[a-f0-9]{64}$/);
    expect(result.accessTokenExpiresAt).toEqual(new Date(expectedExp * 1000));
    expect(result.refreshTokenExpiresAt.getTime()).toBeGreaterThanOrEqual(
      before + 7 * 24 * 60 * 60 * 1000,
    );
    expect(result.refreshTokenExpiresAt.getTime()).toBeLessThanOrEqual(
      after + 7 * 24 * 60 * 60 * 1000,
    );
    expect(userRepository.findWithRolesAndPermissions).toHaveBeenCalledWith({
      email: loginDto.email,
    });
    expect(passwordHasher.verify).toHaveBeenCalledWith(
      'hashed-password',
      'password123',
    );

    const signedPayload = jwtService.sign.mock.calls[0][0] as Record<
      string,
      unknown
    >;
    expect(signedPayload).toEqual(
      expect.objectContaining({
        sub: 'user-id-1',
        email: 'test@example.com',
        sid: 'session-id-1',
        roles: ['ADMIN'],
        permissions: ['users:read', 'users:write', 'posts:read'],
        jti: expect.stringMatching(UUID_V4_REGEX),
      }),
    );

    const jti = signedPayload.jti as string;
    expect(sessionRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-id-1',
        currentJti: jti,
        deviceName: null,
        ipAddress: '192.168.1.10',
        userAgent: 'Mozilla/5.0',
        expiresAt: expect.any(Date),
      }),
    );
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const expectedTokenHash = hashOpaqueToken(result.refreshToken);
    const [
      passedTokenHash,
      passedUserId,
      passedJti,
      passedExpiresAt,
      passedSessionId,
    ] = refreshTokenRepository.create.mock.calls[0];
    expect(refreshTokenRepository.create).toHaveBeenCalledWith(
      expectedTokenHash,
      'user-id-1',
      jti,
      expect.any(Date),
      'session-id-1',
    );
    expect(passedTokenHash).toBe(expectedTokenHash);
    expect(passedUserId).toBe('user-id-1');
    expect(passedJti).toBe(jti);
    expect(passedSessionId).toBe('session-id-1');
    expect(passedExpiresAt.getTime()).toBeGreaterThanOrEqual(
      before + sevenDaysMs,
    );
    expect(passedExpiresAt.getTime()).toBeLessThanOrEqual(after + sevenDaysMs);

    expect(eventPublisher.publish).toHaveBeenCalledTimes(1);
    const [emittedEvent] = eventPublisher.publish.mock.calls[0];
    expect(emittedEvent).toBeInstanceOf(LoginAttemptedEvent);
    expect(emittedEvent).toEqual(
      expect.objectContaining({
        eventName: LOGIN_ATTEMPTED_EVENT,
        userId: 'user-id-1',
        ipAddress: '192.168.1.10',
        userAgent: 'Mozilla/5.0',
        status: 'SUCCESS',
        jti,
      }),
    );
  });

  it('should emit FAILED event and throw UnauthorizedError if user is not found', async () => {
    (userRepository.findWithRolesAndPermissions as jest.Mock).mockResolvedValue(
      null,
    );

    await expect(useCase.execute(loginDto, metadata)).rejects.toThrow(
      UnauthorizedError,
    );
    expect(passwordHasher.verify).toHaveBeenCalledWith(
      undefined,
      loginDto.password,
    );
    expect(refreshTokenRepository.create).not.toHaveBeenCalled();
    expect(eventPublisher.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        eventName: LOGIN_ATTEMPTED_EVENT,
        userId: null,
        ipAddress: '192.168.1.10',
        userAgent: 'Mozilla/5.0',
        status: 'FAILED',
        jti: null,
      }),
    );
  });

  it('should log and not fail the login flow when publishing the event fails', async () => {
    (userRepository.findWithRolesAndPermissions as jest.Mock).mockResolvedValue(
      null,
    );
    eventPublisher.publish.mockRejectedValue(new Error('bus down'));

    await expect(useCase.execute(loginDto, metadata)).rejects.toThrow(
      UnauthorizedError,
    );
    await new Promise(process.nextTick);
    expect(logger.error).toHaveBeenCalledWith(
      { err: expect.any(Error) },
      'Failed to publish login event',
    );
  });

  it('should emit FAILED event and throw UnauthorizedError if password is incorrect', async () => {
    (userRepository.findWithRolesAndPermissions as jest.Mock).mockResolvedValue(
      mockUser,
    );
    passwordHasher.verify.mockResolvedValue(false);

    await expect(useCase.execute(loginDto, metadata)).rejects.toThrow(
      UnauthorizedError,
    );
    expect(refreshTokenRepository.create).not.toHaveBeenCalled();
    expect(eventPublisher.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        eventName: LOGIN_ATTEMPTED_EVENT,
        userId: 'user-id-1',
        ipAddress: '192.168.1.10',
        userAgent: 'Mozilla/5.0',
        status: 'FAILED',
        jti: null,
      }),
    );
  });

  it('should throw ForbiddenError for a soft-deleted user even with ACTIVE status', async () => {
    const deletedUser = testUser({ ...mockUserData, deletedAt: new Date() });
    (userRepository.findWithRolesAndPermissions as jest.Mock).mockResolvedValue(
      deletedUser,
    );
    passwordHasher.verify.mockResolvedValue(true);

    await expect(useCase.execute(loginDto, metadata)).rejects.toThrow(
      ForbiddenError,
    );
    expect(jwtService.sign).not.toHaveBeenCalled();
  });

  it('should emit FAILED event and throw ForbiddenError if user status is not ACTIVE', async () => {
    const inactiveUser = testUser({
      ...mockUserData,
      status: UserStatus.INACTIVE,
    });
    (userRepository.findWithRolesAndPermissions as jest.Mock).mockResolvedValue(
      inactiveUser,
    );
    passwordHasher.verify.mockResolvedValue(true);

    await expect(useCase.execute(loginDto, metadata)).rejects.toThrow(
      ForbiddenError,
    );
    expect(jwtService.sign).not.toHaveBeenCalled();
    expect(refreshTokenRepository.create).not.toHaveBeenCalled();
    expect(eventPublisher.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        eventName: LOGIN_ATTEMPTED_EVENT,
        userId: 'user-id-1',
        ipAddress: '192.168.1.10',
        userAgent: 'Mozilla/5.0',
        status: 'FAILED',
        jti: null,
      }),
    );
  });

  it('should handle undefined roles, permissions, metadata and custom claim paths', async () => {
    const userWithoutRolesAndPermissions = testUser({
      id: 'user-id-2',
      email: 'test2@example.com',
      password: 'hashed-password',
      status: UserStatus.ACTIVE,
    });

    (userRepository.findWithRolesAndPermissions as jest.Mock).mockResolvedValue(
      userWithoutRolesAndPermissions,
    );
    passwordHasher.verify.mockResolvedValue(true);
    jwtService.sign.mockReturnValue('mocked-jwt-token-2');
    jwtService.decode.mockReturnValue(null);
    refreshTokenRepository.create.mockResolvedValue(undefined);

    configService.get.mockReturnValue(null);

    const before = Date.now();
    const result = await useCase.execute(loginDto);
    const after = Date.now();

    expect(result.accessToken).toBe('mocked-jwt-token-2');
    expect(result.refreshToken).toMatch(/^[a-f0-9]{64}$/);
    expect(result.accessTokenExpiresAt.getTime()).toBeGreaterThanOrEqual(
      before + 15 * 60 * 1000,
    );
    expect(result.accessTokenExpiresAt.getTime()).toBeLessThanOrEqual(
      after + 15 * 60 * 1000,
    );
    expect(jwtService.sign).toHaveBeenCalledWith(
      expect.objectContaining({
        sub: 'user-id-2',
        email: 'test2@example.com',
        roles: [],
        permissions: [],
        jti: expect.stringMatching(UUID_V4_REGEX),
      }),
    );
    expect(eventPublisher.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        eventName: LOGIN_ATTEMPTED_EVENT,
        userId: 'user-id-2',
        ipAddress: null,
        userAgent: null,
        status: 'SUCCESS',
      }),
    );
  });

  it('should handle roles with undefined permissions', async () => {
    const userWithRolesWithoutPermissions = testUser({
      id: 'user-id-3',
      email: 'test3@example.com',
      password: 'hashed-password',
      status: UserStatus.ACTIVE,
      roles: [{ id: 'role-1', name: 'USER' }],
    });

    (userRepository.findWithRolesAndPermissions as jest.Mock).mockResolvedValue(
      userWithRolesWithoutPermissions,
    );
    passwordHasher.verify.mockResolvedValue(true);
    jwtService.sign.mockReturnValue('mocked-jwt-token-3');
    refreshTokenRepository.create.mockResolvedValue(undefined);

    const result = await useCase.execute(loginDto);

    expect(result.accessToken).toBe('mocked-jwt-token-3');
    expect(result.refreshToken).toMatch(/^[a-f0-9]{64}$/);
    expect(jwtService.sign).toHaveBeenCalledWith(
      expect.objectContaining({
        sub: 'user-id-3',
        email: 'test3@example.com',
        sid: 'session-id-1',
        roles: ['USER'],
        permissions: [],
        jti: expect.stringMatching(UUID_V4_REGEX),
      }),
    );
  });

  it('should evict least-recently-used sessions when AUTH_MAX_ACTIVE_SESSIONS limit is reached', async () => {
    (userRepository.findWithRolesAndPermissions as jest.Mock).mockResolvedValue(
      mockUser,
    );
    passwordHasher.verify.mockResolvedValue(true);
    jwtService.sign.mockReturnValue('mocked-jwt-token');
    refreshTokenRepository.create.mockResolvedValue(undefined);
    configService.get.mockImplementation((key: string) => {
      if (key === 'AUTH_MAX_ACTIVE_SESSIONS') return 2;
      if (key === 'AUTH_ROLES_CLAIM_PATH') return 'roles';
      if (key === 'AUTH_PERMISSIONS_CLAIM_PATH') return 'permissions';
      return null;
    });

    const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const newest = Session.create(
      { userId: 'user-id-1', currentJti: 'jti-newest', expiresAt: future },
      new UniqueEntityId('sess-newest'),
    );
    const older1 = Session.create(
      { userId: 'user-id-1', currentJti: 'jti-older-1', expiresAt: future },
      new UniqueEntityId('sess-older-1'),
    );
    const oldest = Session.create(
      { userId: 'user-id-1', currentJti: 'jti-oldest', expiresAt: future },
      new UniqueEntityId('sess-oldest'),
    );
    sessionRepository.findActiveByUserId.mockResolvedValue([
      newest,
      older1,
      oldest,
    ]);

    await useCase.execute(loginDto, {
      ...metadata,
      deviceName: 'New Phone',
    });

    expect(blacklistRepository.revokeMany).toHaveBeenCalledWith([
      { jti: 'jti-older-1', expiresAt: expect.any(Date) },
      { jti: 'sid:sess-older-1', expiresAt: expect.any(Date) },
      { jti: 'jti-oldest', expiresAt: expect.any(Date) },
      { jti: 'sid:sess-oldest', expiresAt: expect.any(Date) },
    ]);
    expect(refreshTokenRepository.revokeBySessionIds).toHaveBeenCalledWith([
      'sess-older-1',
      'sess-oldest',
    ]);
    expect(sessionRepository.revokeMany).toHaveBeenCalledWith([
      'sess-older-1',
      'sess-oldest',
    ]);
    expect(logger.info).toHaveBeenCalledWith(
      {
        userId: 'user-id-1',
        evictedCount: 2,
        maxActiveSessions: 2,
      },
      'Evicted oldest active sessions due to AUTH_MAX_ACTIVE_SESSIONS limit',
    );
    expect(sessionRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        deviceName: 'New Phone',
      }),
    );
  });
});
