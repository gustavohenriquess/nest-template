import { type INestApplication, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_PIPE } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { getLoggerToken } from 'nestjs-pino';
import request from 'supertest';
import { LoginUseCase } from '@/auth/application/use-cases/login.use-case';
import { LogoutUseCase } from '@/auth/application/use-cases/logout.use-case';
import { RefreshTokenUseCase } from '@/auth/application/use-cases/refresh-token.use-case';
import { GetSessionsUseCase } from '@/auth/application/use-cases/get-sessions.use-case';
import { RevokeSessionUseCase } from '@/auth/application/use-cases/revoke-session.use-case';
import { LogoutAllUseCase } from '@/auth/application/use-cases/logout-all.use-case';
import { AuthController } from '@/auth/interface/controllers/auth.controller';
import { ZodValidationPipe } from '@/core/pipes/zod-validation.pipe';

describe('Auth Cookie-Only Refresh & Logout (E2E)', () => {
  let app: INestApplication;
  const refreshTokenExecute = jest.fn();
  const logoutExecute = jest.fn();
  const config: Record<string, unknown> = {};

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: APP_PIPE, useClass: ZodValidationPipe },
        { provide: LoginUseCase, useValue: { execute: jest.fn() } },
        {
          provide: RefreshTokenUseCase,
          useValue: { execute: refreshTokenExecute },
        },
        { provide: LogoutUseCase, useValue: { execute: logoutExecute } },
        { provide: GetSessionsUseCase, useValue: { execute: jest.fn() } },
        { provide: RevokeSessionUseCase, useValue: { execute: jest.fn() } },
        { provide: LogoutAllUseCase, useValue: { execute: jest.fn() } },
        {
          provide: ConfigService,
          useValue: { get: jest.fn((key: string) => config[key]) },
        },
        {
          provide: getLoggerToken(AuthController.name),
          useValue: { error: jest.fn() },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.use((req: { user?: unknown }, _res: unknown, next: () => void) => {
      req.user = {
        sub: 'user-1',
        email: 'alice@example.com',
        roles: ['USER'],
        permissions: [],
        jti: 'jti-1',
        exp: 2_000_000_000,
      };
      next();
    });
    app.use(cookieParser());
    await app.listen(0, '127.0.0.1');
  });

  beforeEach(() => {
    refreshTokenExecute.mockReset();
    logoutExecute.mockReset();
    delete config.AUTH_REFRESH_TOKEN_IN_BODY;
  });

  const newTokens = () => ({
    accessToken: 'new-access',
    refreshToken: 'new-refresh',
    accessTokenExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
    refreshTokenExpiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  });

  afterAll(async () => {
    await app.close();
  });

  it('POST /v1/auth/refresh accepts HttpOnly cookie with empty body', async () => {
    const accessTokenExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
    const refreshTokenExpiresAt = new Date(
      Date.now() + 7 * 24 * 60 * 60 * 1000,
    );
    refreshTokenExecute.mockResolvedValue({
      accessToken: 'new-access',
      refreshToken: 'new-refresh',
      accessTokenExpiresAt,
      refreshTokenExpiresAt,
    });

    const response = await request(
      app.getHttpServer() as Parameters<typeof request>[0],
    )
      .post('/v1/auth/refresh')
      .set('Cookie', ['refreshToken=cookie-refresh-token'])
      .expect(200);

    expect(refreshTokenExecute).toHaveBeenCalledWith(
      'cookie-refresh-token',
      expect.objectContaining({
        userAgent: null,
      }),
    );
    // AUTH_REFRESH_TOKEN_IN_BODY off (default): the refresh token is only in the cookie
    expect(response.body).toEqual({ accessToken: 'new-access' });
    const setCookies = response.headers['set-cookie'] as unknown as string[];
    expect(setCookies.some((c) => c.startsWith('accessToken=new-access'))).toBe(
      true,
    );
    expect(
      setCookies.some(
        (c) =>
          c.startsWith('refreshToken=new-refresh') &&
          c.includes('HttpOnly') &&
          c.includes('Path=/api/v1/auth'),
      ),
    ).toBe(true);
  });

  it('POST /v1/auth/refresh returns 401 when body and cookie are missing', async () => {
    await request(app.getHttpServer() as Parameters<typeof request>[0])
      .post('/v1/auth/refresh')
      .expect(401);

    expect(refreshTokenExecute).not.toHaveBeenCalled();
  });

  it('POST /v1/auth/logout accepts HttpOnly cookie with empty body and clears cookies', async () => {
    logoutExecute.mockResolvedValue(undefined);

    const response = await request(
      app.getHttpServer() as Parameters<typeof request>[0],
    )
      .post('/v1/auth/logout')
      .set('Cookie', ['refreshToken=cookie-refresh-token'])
      .expect(204);

    expect(logoutExecute).toHaveBeenCalledWith({
      accessToken: undefined,
      refreshToken: 'cookie-refresh-token',
    });
    const setCookies = response.headers['set-cookie'] as unknown as string[];
    expect(setCookies.some((c) => c.startsWith('accessToken=;'))).toBe(true);
    expect(
      setCookies.some(
        (c) =>
          c.startsWith('refreshToken=;') && c.includes('Path=/api/v1/auth'),
      ),
    ).toBe(true);
    expect(
      setCookies.some(
        (c) => c.startsWith('refreshToken=;') && c.includes('Path=/;'),
      ),
    ).toBe(true);
  });

  it('POST /v1/auth/refresh ignores a body refreshToken by default (401 without the cookie)', async () => {
    await request(app.getHttpServer() as Parameters<typeof request>[0])
      .post('/v1/auth/refresh')
      .send({ refreshToken: 'body-refresh-token' })
      .expect(401);

    expect(refreshTokenExecute).not.toHaveBeenCalled();
  });

  describe('with AUTH_REFRESH_TOKEN_IN_BODY=true (clients without cookies)', () => {
    beforeEach(() => {
      config.AUTH_REFRESH_TOKEN_IN_BODY = true;
    });

    it('POST /v1/auth/refresh reads the body refreshToken and returns it in the body too', async () => {
      refreshTokenExecute.mockResolvedValue(newTokens());

      const response = await request(
        app.getHttpServer() as Parameters<typeof request>[0],
      )
        .post('/v1/auth/refresh')
        .send({ refreshToken: 'body-refresh-token' })
        .expect(200);

      expect(refreshTokenExecute).toHaveBeenCalledWith(
        'body-refresh-token',
        expect.objectContaining({ userAgent: null }),
      );
      expect(response.body).toEqual({
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
      });
      const setCookies = response.headers['set-cookie'] as unknown as string[];
      expect(
        setCookies.some((c) => c.startsWith('refreshToken=new-refresh')),
      ).toBe(true);
    });

    it('POST /v1/auth/logout reads the body refreshToken', async () => {
      logoutExecute.mockResolvedValue(undefined);

      await request(app.getHttpServer() as Parameters<typeof request>[0])
        .post('/v1/auth/logout')
        .send({ refreshToken: 'body-refresh-token' })
        .expect(204);

      expect(logoutExecute).toHaveBeenCalledWith({
        accessToken: undefined,
        refreshToken: 'body-refresh-token',
      });
    });
  });
});
