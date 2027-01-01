import type { Mocked } from 'vitest';
import { Role } from '@/roles/domain/entities/role.entity';
import { Permission } from '@/permissions/domain/entities/permission.entity';
import {
  type CreateUserProps,
  User as UserEntity,
  UserStatus as UserStatusEnum,
} from '@/users/domain/entities/user.entity';
/* eslint-disable @typescript-eslint/unbound-method, @typescript-eslint/no-unsafe-assignment */
import { Test, type TestingModule } from '@nestjs/testing';
import { AUTH_TOKEN_TTL } from '@/auth/domain/auth-token-ttl';
import {
  USER_PASSWORD_REHASHER,
  type UserPasswordRehasher,
} from '@/users/application/ports/user-password-rehasher.port';
import {
  ACCESS_TOKEN_CODEC,
  type AccessTokenCodec,
} from '@/auth/application/ports/access-token-codec.port';
import { ConfigService } from '@nestjs/config';
import { TokenIssuerService } from '@/auth/application/services/token-issuer.service';
import { LoginRejectDelay } from '@/auth/application/services/login-reject-delay.service';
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
  USER_AUTH_READER,
  type UserAuthReader,
} from '@/users/application/ports/user-auth-reader.port';
import {
  REFRESH_TOKEN_REPOSITORY,
  type RefreshTokenRepository,
  SESSION_REPOSITORY,
  type SessionRepository,
} from '@/auth/domain/repositories';
import { Session } from '@/auth/domain/entities/session.entity';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import {
  LOGIN_ATTEMPTED_EVENT,
  LoginAttemptedEvent,
} from '@/auth/domain/events';
import {
  UnauthorizedError,
  ForbiddenError,
  ServiceUnavailableError,
} from '@/core/errors/domain.error';
import {
  LOGIN_LOCKOUT,
  type LoginLockout,
} from '@/auth/application/ports/login-lockout.port';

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
  let userReader: Mocked<UserAuthReader>;
  let passwordHasher: Mocked<PasswordHasher>;
  let refreshTokenRepository: Mocked<RefreshTokenRepository>;
  let sessionRepository: Mocked<SessionRepository>;
  let jwtService: Mocked<AccessTokenCodec>;
  let configService: Mocked<ConfigService>;
  let eventPublisher: Mocked<EventPublisher>;
  let logger: Mocked<PinoLogger>;
  let loginLockout: Mocked<LoginLockout>;
  let passwordRehasher: Mocked<UserPasswordRehasher>;
  let module: TestingModule;

  beforeEach(async () => {
    module = await Test.createTestingModule({
      providers: [
        {
          provide: AUTH_TOKEN_TTL,
          useValue: {
            accessTokenMs: 15 * 60 * 1000,
            refreshTokenMs: 7 * 24 * 60 * 60 * 1000,
          },
        },
        TokenIssuerService,
        LoginRejectDelay,
        LoginUseCase,
        {
          provide: LOGIN_LOCKOUT,
          useValue: {
            isLocked: vi.fn().mockResolvedValue(false),
            registerFailure: vi.fn().mockResolvedValue(null),
            reset: vi.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: USER_AUTH_READER,
          useValue: {
            findForLogin: vi.fn(),
            findForRefresh: vi.fn(),
          },
        },
        {
          provide: PASSWORD_HASHER,
          useValue: {
            hash: vi.fn(),
            verify: vi.fn(),
            needsRehash: vi.fn(),
            // The real hasher queues the task; here it just runs it
            runInQueue: vi.fn((task: () => Promise<void>) => task()),
          },
        },
        {
          provide: USER_PASSWORD_REHASHER,
          useValue: { rehashIfNeeded: vi.fn().mockResolvedValue(undefined) },
        },
        {
          provide: REFRESH_TOKEN_REPOSITORY,
          useValue: {
            create: vi.fn(),
            findByToken: vi.fn(),
            rotate: vi.fn(),
            revoke: vi.fn(),
            revokeByJti: vi.fn(),
            revokeBySessionId: vi.fn(),
            revokeAllForUser: vi.fn(),
          },
        },
        {
          provide: SESSION_REPOSITORY,
          useValue: {
            create: vi.fn(),
            createWithinLimit: vi.fn(),
            findById: vi.fn(),
            findActiveByUserId: vi.fn(),
            updateActivity: vi.fn(),
            revoke: vi.fn(),
            revokeByCurrentJti: vi.fn(),
            revokeAllForUser: vi.fn(),
          },
        },
        {
          provide: ACCESS_TOKEN_CODEC,
          useValue: {
            sign: vi.fn(),
            decode: vi.fn(),
          },
        },
        {
          provide: ConfigService,
          useValue: {
            get: vi.fn(),
            // AUTH_LOGIN_REJECT_DELAY_MS: no wait unless a test sets one
            getOrThrow: vi.fn().mockReturnValue(0),
          },
        },
        {
          provide: EVENT_PUBLISHER,
          useValue: {
            publish: vi.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: getLoggerToken(LoginUseCase.name),
          useValue: {
            info: vi.fn(),
            error: vi.fn(),
            warn: vi.fn(),
            debug: vi.fn(),
          },
        },
      ],
    }).compile();

    useCase = module.get<LoginUseCase>(LoginUseCase);
    userReader = module.get(USER_AUTH_READER);
    passwordHasher = module.get(PASSWORD_HASHER);
    refreshTokenRepository = module.get(REFRESH_TOKEN_REPOSITORY);
    sessionRepository = module.get(SESSION_REPOSITORY);
    jwtService = module.get(ACCESS_TOKEN_CODEC);
    configService = module.get(ConfigService);
    eventPublisher = module.get(EVENT_PUBLISHER);
    logger = module.get(getLoggerToken(LoginUseCase.name));
    loginLockout = module.get(LOGIN_LOCKOUT);
    passwordRehasher = module.get(USER_PASSWORD_REHASHER);

    configService.get.mockImplementation((key: string) => {
      if (key === 'AUTH_ROLES_CLAIM_PATH') return 'roles';
      if (key === 'AUTH_PERMISSIONS_CLAIM_PATH') return 'permissions';
      return null;
    });

    sessionRepository.createWithinLimit.mockImplementation((input) =>
      Promise.resolve({
        session: Session.create(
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
        evictedSessionIds: [],
      }),
    );
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  const mockUserData = {
    id: 'user-id-1',
    email: 'test@example.com',
    password: 'hashed-password',
    status: UserStatus.ACTIVE,
    roles: [
      Role.create({
        name: 'ADMIN',
        permissions: [
          Permission.create({ name: 'users:read' }),
          Permission.create({ name: 'users:write' }),
        ],
      }),
    ],
    permissions: [Permission.create({ name: 'posts:read' })],
  };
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
    userReader.findForLogin.mockResolvedValue(mockUser);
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
    expect(userReader.findForLogin).toHaveBeenCalledWith(loginDto.email);
    expect(passwordHasher.verify).toHaveBeenCalledWith(
      'hashed-password',
      'password123',
      expect.any(Function),
    );

    const signedPayload = jwtService.sign.mock.calls[0][0];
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
    expect(sessionRepository.createWithinLimit).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-id-1',
        currentJti: jti,
        deviceName: null,
        ipAddress: '192.168.1.10',
        userAgent: 'Mozilla/5.0',
        expiresAt: expect.any(Date),
      }),
      // Default limit; access tokens of evicted sessions blacklisted for their TTL
      {
        maxActiveSessions: 5,
        revokedAccessExpiresAt: expect.any(Date),
        verifiedPasswordHash: 'hashed-password',
      },
    );
    expect(logger.info).not.toHaveBeenCalled();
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
    userReader.findForLogin.mockResolvedValue(null);

    await expect(useCase.execute(loginDto, metadata)).rejects.toThrow(
      UnauthorizedError,
    );
    expect(passwordHasher.verify).not.toHaveBeenCalled();
    expect(loginLockout.registerFailure).not.toHaveBeenCalled();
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
    userReader.findForLogin.mockResolvedValue(null);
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
    userReader.findForLogin.mockResolvedValue(mockUser);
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

  // The password changed (or the user was deactivated) between the check and
  // the session: no tokens for the old password
  it('should emit FAILED event and throw UnauthorizedError when the session is refused', async () => {
    userReader.findForLogin.mockResolvedValue(mockUser);
    passwordHasher.verify.mockResolvedValue(true);
    sessionRepository.createWithinLimit.mockResolvedValueOnce(null);

    await expect(useCase.execute(loginDto, metadata)).rejects.toThrow(
      'Incorrect email or password',
    );
    expect(jwtService.sign).not.toHaveBeenCalled();
    expect(refreshTokenRepository.create).not.toHaveBeenCalled();
    expect(eventPublisher.publish).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'FAILED', jti: null }),
    );
  });

  it('should throw ForbiddenError for a soft-deleted user even with ACTIVE status', async () => {
    const deletedUser = testUser({ ...mockUserData, deletedAt: new Date() });
    userReader.findForLogin.mockResolvedValue(deletedUser);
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
    userReader.findForLogin.mockResolvedValue(inactiveUser);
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

  describe('with AUTH_REQUIRE_VERIFIED_EMAIL=true', () => {
    beforeEach(() => {
      configService.get.mockImplementation((key: string) =>
        key === 'AUTH_REQUIRE_VERIFIED_EMAIL' ? true : null,
      );
      passwordHasher.verify.mockResolvedValue(true);
    });

    it('should refuse an unverified e-mail with 403 and emit FAILED', async () => {
      userReader.findForLogin.mockResolvedValue(mockUser);

      await expect(useCase.execute(loginDto, metadata)).rejects.toThrow(
        new ForbiddenError('Email not verified'),
      );
      expect(sessionRepository.createWithinLimit).not.toHaveBeenCalled();
      expect(eventPublisher.publish).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'FAILED', userId: 'user-id-1' }),
      );
    });

    it('should log in a user whose e-mail is verified', async () => {
      userReader.findForLogin.mockResolvedValue(
        testUser({ ...mockUserData, emailVerifiedAt: new Date() }),
      );
      jwtService.sign.mockReturnValue('mocked-jwt-token');
      jwtService.decode.mockReturnValue({ exp: 1 });

      await expect(useCase.execute(loginDto, metadata)).resolves.toMatchObject({
        accessToken: 'mocked-jwt-token',
      });
    });
  });

  it('should not check the e-mail verification while the flag is off', async () => {
    userReader.findForLogin.mockResolvedValue(mockUser);
    passwordHasher.verify.mockResolvedValue(true);
    jwtService.sign.mockReturnValue('mocked-jwt-token');
    jwtService.decode.mockReturnValue({ exp: 1 });

    await expect(useCase.execute(loginDto, metadata)).resolves.toMatchObject({
      accessToken: 'mocked-jwt-token',
    });
  });

  it('should handle undefined roles, permissions, metadata and custom claim paths', async () => {
    const userWithoutRolesAndPermissions = testUser({
      id: 'user-id-2',
      email: 'test2@example.com',
      password: 'hashed-password',
      status: UserStatus.ACTIVE,
    });

    userReader.findForLogin.mockResolvedValue(userWithoutRolesAndPermissions);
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
      roles: [Role.create({ name: 'USER' }, new UniqueEntityId('role-1'))],
    });

    userReader.findForLogin.mockResolvedValue(userWithRolesWithoutPermissions);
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
    userReader.findForLogin.mockResolvedValue(mockUser);
    passwordHasher.verify.mockResolvedValue(true);
    jwtService.sign.mockReturnValue('mocked-jwt-token');
    refreshTokenRepository.create.mockResolvedValue(undefined);
    configService.get.mockImplementation((key: string) => {
      if (key === 'AUTH_MAX_ACTIVE_SESSIONS') return 2;
      if (key === 'AUTH_ROLES_CLAIM_PATH') return 'roles';
      if (key === 'AUTH_PERMISSIONS_CLAIM_PATH') return 'permissions';
      return null;
    });

    sessionRepository.createWithinLimit.mockResolvedValueOnce({
      session: Session.create(
        { userId: 'user-id-1', currentJti: 'jti', expiresAt: new Date() },
        new UniqueEntityId('session-id-1'),
      ),
      evictedSessionIds: ['sess-older-1', 'sess-oldest'],
    });

    const before = Date.now();
    await useCase.execute(loginDto, {
      ...metadata,
      deviceName: 'New Phone',
    });

    const [input, limit] = sessionRepository.createWithinLimit.mock.calls[0];
    expect(input.deviceName).toBe('New Phone');
    expect(limit.maxActiveSessions).toBe(2);
    expect(limit.revokedAccessExpiresAt.getTime()).toBeGreaterThanOrEqual(
      before + 15 * 60 * 1000,
    );
    expect(logger.info).toHaveBeenCalledWith(
      {
        userId: 'user-id-1',
        evictedCount: 2,
        maxActiveSessions: 2,
      },
      'Evicted oldest active sessions due to AUTH_MAX_ACTIVE_SESSIONS limit',
    );
  });

  describe('per-account lockout', () => {
    const lockedUntil = new Date('2027-01-01T12:01:00.000Z');
    const lastEvent = () =>
      eventPublisher.publish.mock.calls.at(-1)?.[0] as LoginAttemptedEvent;

    it('refuses a locked account like a wrong password, without the hash, and audits LOCKED', async () => {
      userReader.findForLogin.mockResolvedValue(mockUser);
      loginLockout.isLocked.mockResolvedValue(true);

      await expect(useCase.execute(loginDto, metadata)).rejects.toThrow(
        new UnauthorizedError('Incorrect email or password'),
      );

      expect(loginLockout.isLocked).toHaveBeenCalledWith('user-id-1');
      expect(passwordHasher.verify).not.toHaveBeenCalled();
      expect(loginLockout.registerFailure).not.toHaveBeenCalled();
      expect(lastEvent()).toMatchObject({
        status: 'LOCKED',
        userId: 'user-id-1',
        jti: null,
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
      });
    });

    it('counts a wrong password without logging a lock under the limit', async () => {
      userReader.findForLogin.mockResolvedValue(mockUser);
      passwordHasher.verify.mockResolvedValue(false);

      await expect(useCase.execute(loginDto, metadata)).rejects.toThrow(
        'Incorrect email or password',
      );

      expect(loginLockout.registerFailure).toHaveBeenCalledWith('user-id-1');
      expect(logger.warn).not.toHaveBeenCalled();
      expect(lastEvent().status).toBe('FAILED');
      expect(loginLockout.reset).not.toHaveBeenCalled();
    });

    it('logs the lock a failure started with the user id and no e-mail', async () => {
      userReader.findForLogin.mockResolvedValue(mockUser);
      passwordHasher.verify.mockResolvedValue(false);
      loginLockout.registerFailure.mockResolvedValue(lockedUntil);

      await expect(useCase.execute(loginDto, metadata)).rejects.toThrow(
        UnauthorizedError,
      );

      expect(logger.warn).toHaveBeenCalledWith(
        { userId: 'user-id-1', lockedUntil },
        'Account locked after repeated login failures',
      );
    });

    it('does not count an inactive user with the right password', async () => {
      userReader.findForLogin.mockResolvedValue(
        testUser({ ...mockUserData, status: UserStatus.INACTIVE }),
      );
      passwordHasher.verify.mockResolvedValue(true);

      await expect(useCase.execute(loginDto, metadata)).rejects.toThrow(
        ForbiddenError,
      );

      expect(loginLockout.registerFailure).not.toHaveBeenCalled();
      expect(loginLockout.reset).not.toHaveBeenCalled();
    });

    it('resets the counter on a successful login', async () => {
      userReader.findForLogin.mockResolvedValue(mockUser);
      passwordHasher.verify.mockResolvedValue(true);
      jwtService.sign.mockReturnValue('mocked-jwt-token');
      jwtService.decode.mockReturnValue({ exp: 1 });

      await useCase.execute(loginDto, metadata);

      expect(loginLockout.reset).toHaveBeenCalledWith('user-id-1');
      expect(loginLockout.registerFailure).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['a wrong password', false],
    ['a successful login', true],
  ])('feeds the refusal delay with the argon2 time of %s', async (_, valid) => {
    const record = vi.spyOn(module.get(LoginRejectDelay), 'record');
    userReader.findForLogin.mockResolvedValue(mockUser);
    // The hasher reports the argon2 time measured inside the queue slot
    passwordHasher.verify.mockImplementation((_hash, _password, onArgon2Ms) => {
      onArgon2Ms?.(12);
      return Promise.resolve(valid);
    });
    jwtService.sign.mockReturnValue('mocked-jwt-token');
    jwtService.decode.mockReturnValue({ exp: 1 });

    await useCase.execute(loginDto, metadata).catch(() => undefined);

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(12);
  });

  it.each([
    ['an unknown e-mail', null, false],
    ['a locked account', 'user', true],
  ])(
    'waits in the argon2 queue before refusing %s, and gets its 503 when it is full',
    async (_, found, locked) => {
      userReader.findForLogin.mockResolvedValue(found ? mockUser : null);
      loginLockout.isLocked.mockResolvedValue(locked);

      await expect(useCase.execute(loginDto, metadata)).rejects.toThrow(
        UnauthorizedError,
      );
      expect(passwordHasher.runInQueue).toHaveBeenCalledTimes(1);

      passwordHasher.runInQueue.mockRejectedValueOnce(
        new ServiceUnavailableError('busy', 1),
      );
      await expect(useCase.execute(loginDto, metadata)).rejects.toThrow(
        ServiceUnavailableError,
      );
    },
  );

  it('does not feed the delay when refusing without argon2', async () => {
    const record = vi.spyOn(module.get(LoginRejectDelay), 'record');
    userReader.findForLogin.mockResolvedValue(null);

    await expect(useCase.execute(loginDto, metadata)).rejects.toThrow(
      UnauthorizedError,
    );
    expect(record).not.toHaveBeenCalled();
  });

  describe('delay before refusing an unknown e-mail or a locked account', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      configService.getOrThrow.mockReturnValue(100);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    // Settles the promise, recording whether it did
    const track = (promise: Promise<unknown>) => {
      const state = { settled: false };
      promise.catch(() => undefined).finally(() => (state.settled = true));
      return state;
    };

    it.each([
      {
        name: 'an unknown e-mail',
        arrange: () => userReader.findForLogin.mockResolvedValue(null),
      },
      {
        name: 'a locked account',
        arrange: () => {
          userReader.findForLogin.mockResolvedValue(mockUser);
          loginLockout.isLocked.mockResolvedValue(true);
        },
      },
    ])(
      'waits AUTH_LOGIN_REJECT_DELAY_MS plus up to 10% for $name',
      async ({ arrange }) => {
        arrange();
        const login = useCase.execute(loginDto, metadata);
        const state = track(login);

        await vi.advanceTimersByTimeAsync(99);
        expect(state.settled).toBe(false);
        // randomInt(11) adds at most 10ms
        await vi.advanceTimersByTimeAsync(11);
        await expect(login).rejects.toThrow(
          new UnauthorizedError('Incorrect email or password'),
        );
        expect(configService.getOrThrow).toHaveBeenCalledWith(
          'AUTH_LOGIN_REJECT_DELAY_MS',
        );
        expect(passwordHasher.verify).not.toHaveBeenCalled();
      },
    );

    // An account a social login created has no password: it must look like a
    // wrong password, time included, and still count toward the lockout
    it('waits the same delay in the argon2 queue for an account without password', async () => {
      userReader.findForLogin.mockResolvedValue(
        testUser({ id: 'social-1', password: undefined }),
      );
      const login = useCase.execute(loginDto, metadata);
      const state = track(login);

      await vi.advanceTimersByTimeAsync(99);
      expect(state.settled).toBe(false);
      await vi.advanceTimersByTimeAsync(11);
      await expect(login).rejects.toThrow(
        new UnauthorizedError('Incorrect email or password'),
      );
      expect(passwordHasher.runInQueue).toHaveBeenCalledTimes(1);
      expect(passwordHasher.verify).not.toHaveBeenCalled();
      expect(loginLockout.registerFailure).toHaveBeenCalledWith('social-1');
      expect(passwordRehasher.rehashIfNeeded).not.toHaveBeenCalled();
    });
  });

  it('should rehash the verified password after the session is created', async () => {
    userReader.findForLogin.mockResolvedValue(mockUser);
    passwordHasher.verify.mockResolvedValue(true);
    jwtService.sign.mockReturnValue('mocked-jwt-token');

    await useCase.execute(loginDto, metadata);

    expect(passwordRehasher.rehashIfNeeded).toHaveBeenCalledWith(
      'user-id-1',
      'hashed-password',
      'password123',
    );
    expect(
      passwordRehasher.rehashIfNeeded.mock.invocationCallOrder[0],
    ).toBeGreaterThan(
      sessionRepository.createWithinLimit.mock.invocationCallOrder[0],
    );
  });

  it('should answer without waiting for the rehash, and log its failure', async () => {
    userReader.findForLogin.mockResolvedValue(mockUser);
    passwordHasher.verify.mockResolvedValue(true);
    jwtService.sign.mockReturnValue('mocked-jwt-token');
    let fail!: (error: Error) => void;
    passwordRehasher.rehashIfNeeded.mockReturnValueOnce(
      new Promise((_, reject) => (fail = reject)),
    );

    await expect(useCase.execute(loginDto, metadata)).resolves.toEqual(
      expect.objectContaining({ accessToken: 'mocked-jwt-token' }),
    );
    expect(logger.error).not.toHaveBeenCalled();

    fail(new Error('busy'));
    await vi.waitFor(() =>
      expect(logger.error).toHaveBeenCalledWith(
        { err: expect.any(Error) },
        'Failed to rehash the password',
      ),
    );
  });

  it('should not rehash when the password is wrong', async () => {
    userReader.findForLogin.mockResolvedValue(mockUser);
    passwordHasher.verify.mockResolvedValue(false);

    await expect(useCase.execute(loginDto, metadata)).rejects.toThrow(
      UnauthorizedError,
    );
    expect(passwordRehasher.rehashIfNeeded).not.toHaveBeenCalled();
  });

  describe('when a concurrent login rehashed the verified hash', () => {
    const rehashed = testUser({ ...mockUserData, password: 'current-hash' });

    beforeEach(() => {
      userReader.findForLogin
        .mockResolvedValueOnce(mockUser)
        .mockResolvedValueOnce(rehashed);
      passwordHasher.verify.mockResolvedValue(true);
      passwordHasher.needsRehash.mockImplementation(
        (hash) => hash === 'hashed-password',
      );
      jwtService.sign.mockReturnValue('mocked-jwt-token');
    });

    it('should retry the session once with the stored hash', async () => {
      const created =
        sessionRepository.createWithinLimit.getMockImplementation();
      sessionRepository.createWithinLimit
        .mockResolvedValueOnce(null)
        .mockImplementationOnce(created!);

      await expect(useCase.execute(loginDto, metadata)).resolves.toEqual(
        expect.objectContaining({ accessToken: 'mocked-jwt-token' }),
      );

      expect(passwordHasher.verify).toHaveBeenLastCalledWith(
        'current-hash',
        'password123',
        expect.any(Function),
      );
      const calls = sessionRepository.createWithinLimit.mock.calls;
      expect(calls.map(([, limit]) => limit.verifiedPasswordHash)).toEqual([
        'hashed-password',
        'current-hash',
      ]);
      expect(calls[1][0].currentJti).toBe(calls[0][0].currentJti);
    });

    it.each([
      ['the stored hash is still old', 'hashed-password', true],
      ['the stored hash refuses the password', 'current-hash', false],
    ])('should refuse when %s', async (_, stored, valid) => {
      userReader.findForLogin.mockReset();
      userReader.findForLogin
        .mockResolvedValueOnce(mockUser)
        .mockResolvedValueOnce(testUser({ ...mockUserData, password: stored }));
      passwordHasher.verify
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(valid);
      sessionRepository.createWithinLimit.mockResolvedValue(null);

      await expect(useCase.execute(loginDto, metadata)).rejects.toThrow(
        UnauthorizedError,
      );
      expect(sessionRepository.createWithinLimit).toHaveBeenCalledTimes(1);
    });

    it('should refuse when the user is gone', async () => {
      userReader.findForLogin.mockReset();
      userReader.findForLogin
        .mockResolvedValueOnce(mockUser)
        .mockResolvedValueOnce(null);
      sessionRepository.createWithinLimit.mockResolvedValue(null);

      await expect(useCase.execute(loginDto, metadata)).rejects.toThrow(
        UnauthorizedError,
      );
      expect(sessionRepository.createWithinLimit).toHaveBeenCalledTimes(1);
    });

    it('should not re-read when the verified hash was current', async () => {
      passwordHasher.needsRehash.mockReturnValue(false);
      sessionRepository.createWithinLimit.mockResolvedValue(null);

      await expect(useCase.execute(loginDto, metadata)).rejects.toThrow(
        UnauthorizedError,
      );
      expect(userReader.findForLogin).toHaveBeenCalledTimes(1);
    });
  });
});
