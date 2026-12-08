/* eslint-disable @typescript-eslint/unbound-method */
import { Test, TestingModule } from '@nestjs/testing';
import type { Request, Response } from 'express';
import { AuthController } from './auth.controller';
import { LoginUseCase } from '@/auth/application/use-cases/login.use-case';
import { LoginDto } from '@/auth/interface/dto/login.dto';

describe('AuthController', () => {
  let controller: AuthController;
  let loginUseCase: jest.Mocked<LoginUseCase>;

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
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
    loginUseCase = module.get(LoginUseCase);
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
});
