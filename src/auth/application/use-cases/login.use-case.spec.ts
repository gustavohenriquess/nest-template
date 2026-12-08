/* eslint-disable @typescript-eslint/unbound-method, @typescript-eslint/no-unsafe-assignment */
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { getLoggerToken, PinoLogger } from 'nestjs-pino';
import * as argon2 from 'argon2';
import { hashOpaqueToken } from '@/core/utils/opaque-token.helper';
import { LoginUseCase } from './login.use-case';
import { UserStatus } from '@/users/domain/user.entity';
import {
  USER_REPOSITORY,
  UserRepository,
} from '@/users/domain/user.repository';
import {
  REFRESH_TOKEN_REPOSITORY,
  RefreshTokenRepository,
} from '@/auth/domain/repositories';
import { USER_LOGGED_IN_EVENT, UserLoggedInEvent } from '@/auth/domain/events';
import { UnauthorizedError, ForbiddenError } from '@/core/errors/domain.error';

jest.mock('argon2');

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('LoginUseCase', () => {
  let useCase: LoginUseCase;
  let userRepository: jest.Mocked<UserRepository>;
  let refreshTokenRepository: jest.Mocked<RefreshTokenRepository>;
  let jwtService: jest.Mocked<JwtService>;
  let configService: jest.Mocked<ConfigService>;
  let eventEmitter: jest.Mocked<EventEmitter2>;
  let logger: jest.Mocked<PinoLogger>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LoginUseCase,
        {
          provide: USER_REPOSITORY,
          useValue: {
            findByEmailWithRolesAndPermissions: jest.fn(),
          },
        },
        {
          provide: REFRESH_TOKEN_REPOSITORY,
          useValue: {
            create: jest.fn(),
            findByToken: jest.fn(),
            revoke: jest.fn(),
            revokeAllForUser: jest.fn(),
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
          provide: EventEmitter2,
          useValue: {
            emit: jest.fn(),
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
    refreshTokenRepository = module.get(REFRESH_TOKEN_REPOSITORY);
    jwtService = module.get(JwtService);
    configService = module.get(ConfigService);
    eventEmitter = module.get(EventEmitter2);
    logger = module.get(getLoggerToken(LoginUseCase.name));

    configService.get.mockImplementation((key: string) => {
      if (key === 'AUTH_ROLES_CLAIM_PATH') return 'roles';
      if (key === 'AUTH_PERMISSIONS_CLAIM_PATH') return 'permissions';
      return null;
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  const mockUser = {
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
  };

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
    (
      userRepository.findByEmailWithRolesAndPermissions as jest.Mock
    ).mockResolvedValue(mockUser);
    (argon2.verify as jest.Mock).mockResolvedValue(true);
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
    expect(
      userRepository.findByEmailWithRolesAndPermissions,
    ).toHaveBeenCalledWith(loginDto.email);
    expect(argon2.verify).toHaveBeenCalledWith(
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
        roles: ['ADMIN'],
        permissions: ['users:read', 'users:write', 'posts:read'],
        jti: expect.stringMatching(UUID_V4_REGEX),
      }),
    );

    const jti = signedPayload.jti as string;
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const expectedTokenHash = hashOpaqueToken(result.refreshToken);
    const [passedTokenHash, passedUserId, passedJti, passedExpiresAt] =
      refreshTokenRepository.create.mock.calls[0];
    expect(refreshTokenRepository.create).toHaveBeenCalledWith(
      expectedTokenHash,
      'user-id-1',
      jti,
      expect.any(Date),
    );
    expect(passedTokenHash).toBe(expectedTokenHash);
    expect(passedUserId).toBe('user-id-1');
    expect(passedJti).toBe(jti);
    expect(passedExpiresAt.getTime()).toBeGreaterThanOrEqual(
      before + sevenDaysMs,
    );
    expect(passedExpiresAt.getTime()).toBeLessThanOrEqual(after + sevenDaysMs);

    expect(eventEmitter.emit).toHaveBeenCalledTimes(1);
    const [emittedEventName, emittedEvent] = eventEmitter.emit.mock.calls[0];
    expect(emittedEventName).toBe(USER_LOGGED_IN_EVENT);
    expect(emittedEvent).toBeInstanceOf(UserLoggedInEvent);
    expect(emittedEvent).toEqual(
      expect.objectContaining({
        userId: 'user-id-1',
        ipAddress: '192.168.1.10',
        userAgent: 'Mozilla/5.0',
        status: 'SUCCESS',
        jti,
      }),
    );
  });

  it('should emit FAILED event and throw UnauthorizedError if user is not found', async () => {
    (
      userRepository.findByEmailWithRolesAndPermissions as jest.Mock
    ).mockResolvedValue(null);

    await expect(useCase.execute(loginDto, metadata)).rejects.toThrow(
      UnauthorizedError,
    );
    expect(argon2.verify).not.toHaveBeenCalled();
    expect(refreshTokenRepository.create).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalled();
    expect(eventEmitter.emit).toHaveBeenCalledWith(
      USER_LOGGED_IN_EVENT,
      expect.objectContaining({
        userId: null,
        ipAddress: '192.168.1.10',
        userAgent: 'Mozilla/5.0',
        status: 'FAILED',
        jti: null,
      }),
    );
  });

  it('should emit FAILED event and throw UnauthorizedError if password is incorrect', async () => {
    (
      userRepository.findByEmailWithRolesAndPermissions as jest.Mock
    ).mockResolvedValue(mockUser);
    (argon2.verify as jest.Mock).mockResolvedValue(false);

    await expect(useCase.execute(loginDto, metadata)).rejects.toThrow(
      UnauthorizedError,
    );
    expect(refreshTokenRepository.create).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalled();
    expect(eventEmitter.emit).toHaveBeenCalledWith(
      USER_LOGGED_IN_EVENT,
      expect.objectContaining({
        userId: 'user-id-1',
        ipAddress: '192.168.1.10',
        userAgent: 'Mozilla/5.0',
        status: 'FAILED',
        jti: null,
      }),
    );
  });

  it('should emit FAILED event and throw ForbiddenError if user status is not ACTIVE', async () => {
    const inactiveUser = { ...mockUser, status: UserStatus.INACTIVE };
    (
      userRepository.findByEmailWithRolesAndPermissions as jest.Mock
    ).mockResolvedValue(inactiveUser);
    (argon2.verify as jest.Mock).mockResolvedValue(true);

    await expect(useCase.execute(loginDto, metadata)).rejects.toThrow(
      ForbiddenError,
    );
    expect(jwtService.sign).not.toHaveBeenCalled();
    expect(refreshTokenRepository.create).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalled();
    expect(eventEmitter.emit).toHaveBeenCalledWith(
      USER_LOGGED_IN_EVENT,
      expect.objectContaining({
        userId: 'user-id-1',
        ipAddress: '192.168.1.10',
        userAgent: 'Mozilla/5.0',
        status: 'FAILED',
        jti: null,
      }),
    );
  });

  it('should handle undefined roles, permissions, metadata and custom claim paths', async () => {
    const userWithoutRolesAndPermissions = {
      id: 'user-id-2',
      email: 'test2@example.com',
      password: 'hashed-password',
      status: UserStatus.ACTIVE,
    };

    (
      userRepository.findByEmailWithRolesAndPermissions as jest.Mock
    ).mockResolvedValue(userWithoutRolesAndPermissions);
    (argon2.verify as jest.Mock).mockResolvedValue(true);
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
    expect(eventEmitter.emit).toHaveBeenCalledWith(
      USER_LOGGED_IN_EVENT,
      expect.objectContaining({
        userId: 'user-id-2',
        ipAddress: null,
        userAgent: null,
        status: 'SUCCESS',
      }),
    );
  });

  it('should handle roles with undefined permissions', async () => {
    const userWithRolesWithoutPermissions = {
      id: 'user-id-3',
      email: 'test3@example.com',
      password: 'hashed-password',
      status: UserStatus.ACTIVE,
      roles: [{ id: 'role-1', name: 'USER' }],
    };

    (
      userRepository.findByEmailWithRolesAndPermissions as jest.Mock
    ).mockResolvedValue(userWithRolesWithoutPermissions);
    (argon2.verify as jest.Mock).mockResolvedValue(true);
    jwtService.sign.mockReturnValue('mocked-jwt-token-3');
    refreshTokenRepository.create.mockResolvedValue(undefined);

    const result = await useCase.execute(loginDto);

    expect(result.accessToken).toBe('mocked-jwt-token-3');
    expect(result.refreshToken).toMatch(/^[a-f0-9]{64}$/);
    expect(jwtService.sign).toHaveBeenCalledWith(
      expect.objectContaining({
        sub: 'user-id-3',
        email: 'test3@example.com',
        roles: ['USER'],
        permissions: [],
        jti: expect.stringMatching(UUID_V4_REGEX),
      }),
    );
  });
});
