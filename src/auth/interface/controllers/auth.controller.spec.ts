/* eslint-disable @typescript-eslint/unbound-method */
import { UnauthorizedException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { Request, Response } from 'express';
import { AuthController } from './auth.controller';
import { LoginUseCase } from '@/auth/application/use-cases/login.use-case';
import { RefreshTokenUseCase } from '@/auth/application/use-cases/refresh-token.use-case';
import { LogoutUseCase } from '@/auth/application/use-cases/logout.use-case';
import { LoginDto } from '@/auth/interface/dto/login.dto';
import type { UserSession } from '@/core/auth/interfaces/user-session.interface';

describe('AuthController', () => {
  let controller: AuthController;
  let loginUseCase: jest.Mocked<LoginUseCase>;
  let refreshTokenUseCase: jest.Mocked<RefreshTokenUseCase>;
  let logoutUseCase: jest.Mocked<LogoutUseCase>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        {
          provide: LoginUseCase,
          useValue: {
            execute: jest.fn(),
          },
        },
        {
          provide: RefreshTokenUseCase,
          useValue: {
            execute: jest.fn(),
          },
        },
        {
          provide: LogoutUseCase,
          useValue: {
            execute: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
    loginUseCase = module.get(LoginUseCase);
    refreshTokenUseCase = module.get(RefreshTokenUseCase);
    logoutUseCase = module.get(LogoutUseCase);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('should extract client metadata, call loginUseCase, set cookies using expires, and return both tokens', async () => {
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
      headers: { 'user-agent': 'Mozilla/5.0' },
    } as unknown as Request;

    const mockResponse = {
      cookie: jest.fn(),
    } as unknown as Response;

    const result = await controller.login(loginDto, mockRequest, mockResponse);

    expect(loginUseCase.execute).toHaveBeenCalledTimes(1);
    expect(loginUseCase.execute).toHaveBeenCalledWith(loginDto, {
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
        expires: refreshTokenExpiresAt,
      }),
    );
    expect(result).toEqual({
      accessToken: 'jwt-token',
      refreshToken: 'refresh-token',
    });
  });

  it('should normalize missing ip and user-agent to null', async () => {
    const loginDto: LoginDto = {
      email: 'test@example.com',
      password: 'password123',
    };

    loginUseCase.execute.mockResolvedValue({
      accessToken: 'jwt-token',
      refreshToken: 'refresh-token',
      accessTokenExpiresAt: new Date(),
      refreshTokenExpiresAt: new Date(),
    });

    const mockRequest = {
      headers: {},
    } as unknown as Request;

    const mockResponse = {
      cookie: jest.fn(),
    } as unknown as Response;

    await controller.login(loginDto, mockRequest, mockResponse);

    expect(loginUseCase.execute).toHaveBeenCalledWith(loginDto, {
      ipAddress: null,
      userAgent: null,
    });
  });

  describe('refresh', () => {
    it('should refresh tokens using body refreshToken, update cookies, and return new pair', async () => {
      const accessTokenExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
      const refreshTokenExpiresAt = new Date(
        Date.now() + 7 * 24 * 60 * 60 * 1000,
      );

      refreshTokenUseCase.execute.mockResolvedValue({
        accessToken: 'new-jwt-token',
        refreshToken: 'new-refresh-token',
        accessTokenExpiresAt,
        refreshTokenExpiresAt,
      });

      const mockRequest = { cookies: {} } as unknown as Request;
      const mockResponse = { cookie: jest.fn() } as unknown as Response;

      const result = await controller.refresh(
        { refreshToken: 'body-refresh-token' },
        mockRequest,
        mockResponse,
      );

      expect(refreshTokenUseCase.execute).toHaveBeenCalledWith(
        'body-refresh-token',
      );
      expect(mockResponse.cookie).toHaveBeenCalledWith(
        'accessToken',
        'new-jwt-token',
        expect.objectContaining({
          httpOnly: true,
          sameSite: 'lax',
          expires: accessTokenExpiresAt,
        }),
      );
      expect(mockResponse.cookie).toHaveBeenCalledWith(
        'refreshToken',
        'new-refresh-token',
        expect.objectContaining({
          httpOnly: true,
          sameSite: 'lax',
          expires: refreshTokenExpiresAt,
        }),
      );
      expect(result).toEqual({
        accessToken: 'new-jwt-token',
        refreshToken: 'new-refresh-token',
      });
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
      const mockResponse = { cookie: jest.fn() } as unknown as Response;

      await controller.refresh({}, mockRequest, mockResponse);

      expect(refreshTokenUseCase.execute).toHaveBeenCalledWith(
        'cookie-refresh-token',
      );
    });

    it('should throw UnauthorizedException when neither body nor cookie has refreshToken', async () => {
      const mockRequest = { cookies: {} } as unknown as Request;
      const mockResponse = { cookie: jest.fn() } as unknown as Response;

      await expect(
        controller.refresh({}, mockRequest, mockResponse),
      ).rejects.toThrow(UnauthorizedException);
      expect(refreshTokenUseCase.execute).not.toHaveBeenCalled();
    });
  });

  describe('logout', () => {
    const userSession: UserSession = {
      sub: 'user-123',
      email: 'test@example.com',
      roles: ['ADMIN'],
      permissions: [],
      jti: 'jti-123',
      exp: 1800000000,
    };

    it('should call logoutUseCase with jti, exp, body refreshToken and clear auth cookies', async () => {
      logoutUseCase.execute.mockResolvedValue(undefined);
      const mockRequest = { cookies: {} } as unknown as Request;
      const mockResponse = { clearCookie: jest.fn() } as unknown as Response;

      await controller.logout(
        userSession,
        { refreshToken: 'body-refresh' },
        mockRequest,
        mockResponse,
      );

      expect(logoutUseCase.execute).toHaveBeenCalledWith({
        jti: 'jti-123',
        exp: 1800000000,
        refreshToken: 'body-refresh',
      });
      expect(mockResponse.clearCookie).toHaveBeenCalledWith(
        'accessToken',
        expect.objectContaining({ httpOnly: true, sameSite: 'lax' }),
      );
      expect(mockResponse.clearCookie).toHaveBeenCalledWith(
        'refreshToken',
        expect.objectContaining({ httpOnly: true, sameSite: 'lax' }),
      );
    });

    it('should fall back to refreshToken cookie on logout when body is empty', async () => {
      logoutUseCase.execute.mockResolvedValue(undefined);
      const mockRequest = {
        cookies: { refreshToken: 'cookie-refresh' },
      } as unknown as Request;
      const mockResponse = { clearCookie: jest.fn() } as unknown as Response;

      await controller.logout(userSession, {}, mockRequest, mockResponse);

      expect(logoutUseCase.execute).toHaveBeenCalledWith({
        jti: 'jti-123',
        exp: 1800000000,
        refreshToken: 'cookie-refresh',
      });
    });

    it('should still blacklist jti and clear cookies when refreshToken is absent', async () => {
      logoutUseCase.execute.mockResolvedValue(undefined);
      const mockRequest = { cookies: {} } as unknown as Request;
      const mockResponse = { clearCookie: jest.fn() } as unknown as Response;

      await controller.logout(userSession, {}, mockRequest, mockResponse);

      expect(logoutUseCase.execute).toHaveBeenCalledWith({
        jti: 'jti-123',
        exp: 1800000000,
        refreshToken: undefined,
      });
      expect(mockResponse.clearCookie).toHaveBeenCalledTimes(2);
    });
  });
});
