/* eslint-disable @typescript-eslint/unbound-method */
import type { Mocked } from 'vitest';
import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Request, Response } from 'express';
import { AuthController } from './auth.controller';
import { LoginUseCase } from '@/auth/application/use-cases/login.use-case';
import { RefreshTokenUseCase } from '@/auth/application/use-cases/refresh-token.use-case';
import { LogoutUseCase } from '@/auth/application/use-cases/logout.use-case';
import { GetSessionsUseCase } from '@/auth/application/use-cases/get-sessions.use-case';
import { RevokeSessionUseCase } from '@/auth/application/use-cases/revoke-session.use-case';
import { LogoutAllUseCase } from '@/auth/application/use-cases/logout-all.use-case';
import { type LoginDto } from '@/auth/interface/dto/login.dto';
import type { UserSession } from '@/core/auth/interfaces/user-session.interface';

describe('AuthController', () => {
  let controller: AuthController;
  let loginUseCase: Mocked<LoginUseCase>;
  let refreshTokenUseCase: Mocked<RefreshTokenUseCase>;
  let logoutUseCase: Mocked<LogoutUseCase>;
  let getSessionsUseCase: Mocked<GetSessionsUseCase>;
  let revokeSessionUseCase: Mocked<RevokeSessionUseCase>;
  let logoutAllUseCase: Mocked<LogoutAllUseCase>;

  const userSession: UserSession = {
    sub: 'user-123',
    email: 'test@example.com',
    roles: ['ADMIN'],
    permissions: [],
    jti: 'jti-123',
    sid: 'sess-current',
    exp: 1800000000,
  };

  let config: Record<string, unknown>;

  beforeEach(async () => {
    config = {};
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: LoginUseCase, useValue: { execute: vi.fn() } },
        { provide: RefreshTokenUseCase, useValue: { execute: vi.fn() } },
        { provide: LogoutUseCase, useValue: { execute: vi.fn() } },
        { provide: GetSessionsUseCase, useValue: { execute: vi.fn() } },
        { provide: RevokeSessionUseCase, useValue: { execute: vi.fn() } },
        { provide: LogoutAllUseCase, useValue: { execute: vi.fn() } },
        {
          provide: ConfigService,
          useValue: { get: vi.fn((key: string) => config[key]) },
        },
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
    loginUseCase = module.get(LoginUseCase);
    refreshTokenUseCase = module.get(RefreshTokenUseCase);
    logoutUseCase = module.get(LogoutUseCase);
    getSessionsUseCase = module.get(GetSessionsUseCase);
    revokeSessionUseCase = module.get(RevokeSessionUseCase);
    logoutAllUseCase = module.get(LogoutAllUseCase);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('should extract client metadata and deviceName header, call loginUseCase, set cookies, and return both tokens', async () => {
    const loginDto: LoginDto = {
      email: 'test@example.com',
      password: 'password123',
    };
    const accessTokenExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
    const refreshTokenExpiresAt = new Date(
      Date.now() + 7 * 24 * 60 * 60 * 1000,
    );

    loginUseCase.execute.mockResolvedValue({
      accessToken: 'jwt-token',
      refreshToken: 'refresh-token',
      accessTokenExpiresAt,
      refreshTokenExpiresAt,
    });

    const mockRequest = {
      ip: '192.168.1.50',
      headers: {
        'user-agent': 'Mozilla/5.0',
        'x-device-name': ' iPhone 16 ',
      },
    } as unknown as Request;
    const mockResponse = {
      cookie: vi.fn(),
      clearCookie: vi.fn(),
    } as unknown as Response;

    const result = await controller.login(loginDto, mockRequest, mockResponse);

    expect(loginUseCase.execute).toHaveBeenCalledWith(loginDto, {
      deviceName: 'iPhone 16',
      ipAddress: '192.168.1.50',
      userAgent: 'Mozilla/5.0',
    });
    expect(mockResponse.cookie).toHaveBeenCalledWith(
      'accessToken',
      'jwt-token',
      expect.objectContaining({
        httpOnly: true,
        sameSite: 'lax',
        expires: accessTokenExpiresAt,
      }),
    );
    expect(mockResponse.cookie).toHaveBeenCalledWith(
      'refreshToken',
      'refresh-token',
      expect.objectContaining({
        httpOnly: true,
        sameSite: 'lax',
        path: '/api/v1/auth',
        expires: refreshTokenExpiresAt,
      }),
    );
    expect(mockResponse.clearCookie).toHaveBeenCalledWith(
      'refreshToken',
      expect.objectContaining({ path: '/' }),
    );
    // AUTH_REFRESH_TOKEN_IN_BODY is off by default: the cookie carries it
    expect(result).toEqual({ accessToken: 'jwt-token' });
  });

  it('should also return the refresh token in the login body when AUTH_REFRESH_TOKEN_IN_BODY is on', async () => {
    config.AUTH_REFRESH_TOKEN_IN_BODY = true;
    loginUseCase.execute.mockResolvedValue({
      accessToken: 'jwt-token',
      refreshToken: 'refresh-token',
      accessTokenExpiresAt: new Date(),
      refreshTokenExpiresAt: new Date(),
    });
    const mockResponse = {
      cookie: vi.fn(),
      clearCookie: vi.fn(),
    } as unknown as Response;

    const result = await controller.login(
      { email: 'test@example.com', password: 'password123' },
      { headers: {} } as unknown as Request,
      mockResponse,
    );

    expect(result).toEqual({
      accessToken: 'jwt-token',
      refreshToken: 'refresh-token',
    });
    expect(mockResponse.cookie).toHaveBeenCalledWith(
      'refreshToken',
      'refresh-token',
      expect.objectContaining({ httpOnly: true }),
    );
  });

  it('should answer 404, like a missing route, when the password login is off', async () => {
    config.AUTH_PASSWORD_LOGIN_ENABLED = false;

    await expect(
      controller.login(
        { email: 'test@example.com', password: 'password123' },
        {
          headers: {},
          method: 'POST',
          originalUrl: '/api/v1/auth/login',
        } as unknown as Request,
        {} as Response,
      ),
    ).rejects.toThrow(new NotFoundException('Cannot POST /api/v1/auth/login'));
    expect(loginUseCase.execute).not.toHaveBeenCalled();
  });

  it('should list only the enabled login methods', () => {
    config.AUTH_PASSWORD_LOGIN_ENABLED = true;
    config.OIDC_APPLE_ENABLED = true;

    expect(controller.providers()).toEqual({
      providers: ['password', 'apple'],
    });
  });

  it('should normalize missing metadata and prefer dto.deviceName', async () => {
    const loginDto: LoginDto = {
      email: 'test@example.com',
      password: 'password123',
      deviceName: 'MacBook',
    };
    loginUseCase.execute.mockResolvedValue({
      accessToken: 'jwt-token',
      refreshToken: 'refresh-token',
      accessTokenExpiresAt: new Date(),
      refreshTokenExpiresAt: new Date(),
    });

    const mockRequest = { headers: {} } as unknown as Request;
    const mockResponse = {
      cookie: vi.fn(),
      clearCookie: vi.fn(),
    } as unknown as Response;

    await controller.login(loginDto, mockRequest, mockResponse);

    expect(loginUseCase.execute).toHaveBeenCalledWith(loginDto, {
      deviceName: 'MacBook',
      ipAddress: null,
      userAgent: null,
    });
  });

  describe('refresh', () => {
    it('should refresh tokens using body refreshToken and forward metadata when AUTH_REFRESH_TOKEN_IN_BODY is on', async () => {
      config.AUTH_REFRESH_TOKEN_IN_BODY = true;
      refreshTokenUseCase.execute.mockResolvedValue({
        accessToken: 'new-jwt-token',
        refreshToken: 'new-refresh-token',
        accessTokenExpiresAt: new Date(),
        refreshTokenExpiresAt: new Date(),
      });

      const mockRequest = {
        ip: '10.0.0.1',
        headers: { 'user-agent': 'Agent/1.0' },
        cookies: {},
      } as unknown as Request;
      const mockResponse = {
        cookie: vi.fn(),
        clearCookie: vi.fn(),
      } as unknown as Response;

      const result = await controller.refresh(
        { refreshToken: 'body-refresh-token' },
        mockRequest,
        mockResponse,
      );

      expect(refreshTokenUseCase.execute).toHaveBeenCalledWith(
        'body-refresh-token',
        { ipAddress: '10.0.0.1', userAgent: 'Agent/1.0' },
      );
      expect(result).toEqual({
        accessToken: 'new-jwt-token',
        refreshToken: 'new-refresh-token',
      });
    });

    it('should ignore the body refreshToken and use the cookie when AUTH_REFRESH_TOKEN_IN_BODY is off', async () => {
      refreshTokenUseCase.execute.mockResolvedValue({
        accessToken: 'new-jwt-token',
        refreshToken: 'new-refresh-token',
        accessTokenExpiresAt: new Date(),
        refreshTokenExpiresAt: new Date(),
      });
      const mockRequest = {
        cookies: { refreshToken: 'cookie-refresh-token' },
      } as unknown as Request;
      const mockResponse = {
        cookie: vi.fn(),
        clearCookie: vi.fn(),
      } as unknown as Response;

      const result = await controller.refresh(
        { refreshToken: 'body-refresh-token' },
        mockRequest,
        mockResponse,
      );

      expect(refreshTokenUseCase.execute).toHaveBeenCalledWith(
        'cookie-refresh-token',
        { ipAddress: null, userAgent: null },
      );
      expect(result).toEqual({ accessToken: 'new-jwt-token' });
    });

    it('should reject a body-only refreshToken when AUTH_REFRESH_TOKEN_IN_BODY is off', async () => {
      const mockResponse = {
        cookie: vi.fn(),
        clearCookie: vi.fn(),
      } as unknown as Response;

      await expect(
        controller.refresh(
          { refreshToken: 'body-refresh-token' },
          { cookies: {} } as unknown as Request,
          mockResponse,
        ),
      ).rejects.toThrow(UnauthorizedException);
      expect(refreshTokenUseCase.execute).not.toHaveBeenCalled();
    });

    it('should fall back to refreshToken cookie when body is empty', async () => {
      refreshTokenUseCase.execute.mockResolvedValue({
        accessToken: 'new-jwt-token',
        refreshToken: 'new-refresh-token',
        accessTokenExpiresAt: new Date(),
        refreshTokenExpiresAt: new Date(),
      });

      const mockRequest = {
        cookies: { refreshToken: 'cookie-refresh-token' },
      } as unknown as Request;
      const mockResponse = {
        cookie: vi.fn(),
        clearCookie: vi.fn(),
      } as unknown as Response;

      await controller.refresh({}, mockRequest, mockResponse);

      expect(refreshTokenUseCase.execute).toHaveBeenCalledWith(
        'cookie-refresh-token',
        { ipAddress: null, userAgent: null },
      );
    });

    it('should throw UnauthorizedException when neither body nor cookie has refreshToken', async () => {
      const mockRequest = { cookies: {} } as unknown as Request;
      const mockResponse = {
        cookie: vi.fn(),
        clearCookie: vi.fn(),
      } as unknown as Response;

      await expect(
        controller.refresh({}, mockRequest, mockResponse),
      ).rejects.toThrow(UnauthorizedException);
      expect(refreshTokenUseCase.execute).not.toHaveBeenCalled();
    });
  });

  describe('logout', () => {
    it('should extract Bearer accessToken and body refreshToken and clear cookies when AUTH_REFRESH_TOKEN_IN_BODY is on', async () => {
      config.AUTH_REFRESH_TOKEN_IN_BODY = true;
      logoutUseCase.execute.mockResolvedValue(undefined);
      const mockRequest = {
        cookies: {},
        headers: { authorization: 'Bearer raw-jwt' },
      } as unknown as Request;
      const mockResponse = { clearCookie: vi.fn() } as unknown as Response;

      await controller.logout(
        { refreshToken: 'body-refresh' },
        mockRequest,
        mockResponse,
      );

      expect(logoutUseCase.execute).toHaveBeenCalledWith({
        accessToken: 'raw-jwt',
        refreshToken: 'body-refresh',
      });
      expect(mockResponse.clearCookie).toHaveBeenCalledTimes(3);
      expect(mockResponse.clearCookie).toHaveBeenCalledWith(
        'refreshToken',
        expect.objectContaining({ path: '/api/v1/auth' }),
      );
      expect(mockResponse.clearCookie).toHaveBeenCalledWith(
        'refreshToken',
        expect.objectContaining({ path: '/' }),
      );
    });

    it('should ignore the body refreshToken on logout when AUTH_REFRESH_TOKEN_IN_BODY is off', async () => {
      logoutUseCase.execute.mockResolvedValue(undefined);
      const mockRequest = {
        cookies: { refreshToken: 'cookie-refresh' },
        headers: {},
      } as unknown as Request;
      const mockResponse = { clearCookie: vi.fn() } as unknown as Response;

      await controller.logout(
        { refreshToken: 'body-refresh' },
        mockRequest,
        mockResponse,
      );

      expect(logoutUseCase.execute).toHaveBeenCalledWith({
        accessToken: undefined,
        refreshToken: 'cookie-refresh',
      });
    });

    it('should extract accessToken and refreshToken from cookies', async () => {
      logoutUseCase.execute.mockResolvedValue(undefined);
      const mockRequest = {
        cookies: {
          accessToken: 'cookie-jwt',
          refreshToken: 'cookie-refresh',
        },
        headers: {},
      } as unknown as Request;
      const mockResponse = { clearCookie: vi.fn() } as unknown as Response;

      await controller.logout({}, mockRequest, mockResponse);

      expect(logoutUseCase.execute).toHaveBeenCalledWith({
        accessToken: 'cookie-jwt',
        refreshToken: 'cookie-refresh',
      });
    });

    it('should pass undefined tokens when neither headers nor cookies contain them', async () => {
      logoutUseCase.execute.mockResolvedValue(undefined);
      const mockRequest = { cookies: {}, headers: {} } as unknown as Request;
      const mockResponse = { clearCookie: vi.fn() } as unknown as Response;

      await controller.logout({}, mockRequest, mockResponse);

      expect(logoutUseCase.execute).toHaveBeenCalledWith({
        accessToken: undefined,
        refreshToken: undefined,
      });
    });
  });

  describe('sessions management', () => {
    it('should list active sessions for current user', async () => {
      const sessions = [
        {
          id: 'sess-current',
          deviceName: 'MacBook',
          ipAddress: '127.0.0.1',
          userAgent: 'Chrome',
          lastUsedAt: new Date(),
          createdAt: new Date(),
          expiresAt: new Date(),
          isCurrent: true,
        },
      ];
      getSessionsUseCase.execute.mockResolvedValue(sessions);

      const result = await controller.getSessions(userSession);

      expect(getSessionsUseCase.execute).toHaveBeenCalledWith(
        'user-123',
        'sess-current',
      );
      expect(result).toEqual(sessions);
    });

    it('should revoke another session without clearing cookies', async () => {
      revokeSessionUseCase.execute.mockResolvedValue(undefined);
      const mockResponse = { clearCookie: vi.fn() } as unknown as Response;

      await controller.revokeSession(
        userSession,
        { sessionId: 'sess-other' },
        mockResponse,
      );

      expect(revokeSessionUseCase.execute).toHaveBeenCalledWith(
        'user-123',
        'sess-other',
      );
      expect(mockResponse.clearCookie).not.toHaveBeenCalled();
    });

    it('should clear cookies when revoking the current session', async () => {
      revokeSessionUseCase.execute.mockResolvedValue(undefined);
      const mockResponse = { clearCookie: vi.fn() } as unknown as Response;

      await controller.revokeSession(
        userSession,
        { sessionId: 'sess-current' },
        mockResponse,
      );

      expect(mockResponse.clearCookie).toHaveBeenCalledTimes(3);
    });

    it('should clear cookies on logoutAll when exceptCurrent is false', async () => {
      logoutAllUseCase.execute.mockResolvedValue(undefined);
      const mockResponse = { clearCookie: vi.fn() } as unknown as Response;

      await controller.logoutAll(
        userSession,
        { exceptCurrent: false },
        mockResponse,
      );

      expect(logoutAllUseCase.execute).toHaveBeenCalledWith({
        userId: 'user-123',
        currentSid: 'sess-current',
        currentJti: 'jti-123',
        currentExp: 1800000000,
        exceptCurrent: false,
      });
      expect(mockResponse.clearCookie).toHaveBeenCalledTimes(3);
    });

    it('should keep cookies on logoutAll when exceptCurrent is true', async () => {
      logoutAllUseCase.execute.mockResolvedValue(undefined);
      const mockResponse = { clearCookie: vi.fn() } as unknown as Response;

      await controller.logoutAll(
        userSession,
        { exceptCurrent: true },
        mockResponse,
      );

      expect(logoutAllUseCase.execute).toHaveBeenCalledWith({
        userId: 'user-123',
        currentSid: 'sess-current',
        currentJti: 'jti-123',
        currentExp: 1800000000,
        exceptCurrent: true,
      });
      expect(mockResponse.clearCookie).not.toHaveBeenCalled();
    });

    it('should treat a missing body on logoutAll as exceptCurrent false', async () => {
      logoutAllUseCase.execute.mockResolvedValue(undefined);
      const mockResponse = { clearCookie: vi.fn() } as unknown as Response;

      await controller.logoutAll(
        userSession,
        undefined as unknown as { exceptCurrent: boolean },
        mockResponse,
      );

      expect(logoutAllUseCase.execute).toHaveBeenCalledWith(
        expect.objectContaining({ exceptCurrent: false }),
      );
      expect(mockResponse.clearCookie).toHaveBeenCalledTimes(3);
    });
  });
});
