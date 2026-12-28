import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { LoginUseCase } from '@/auth/application/use-cases/login.use-case';
import { RefreshTokenUseCase } from '@/auth/application/use-cases/refresh-token.use-case';
import { LogoutUseCase } from '@/auth/application/use-cases/logout.use-case';
import { GetSessionsUseCase } from '@/auth/application/use-cases/get-sessions.use-case';
import { RevokeSessionUseCase } from '@/auth/application/use-cases/revoke-session.use-case';
import { LogoutAllUseCase } from '@/auth/application/use-cases/logout-all.use-case';
import { LoginDto } from '@/auth/interface/dto/login.dto';
import { RefreshTokenDto } from '@/auth/interface/dto/refresh-token.dto';
import { LogoutAllDto } from '@/auth/interface/dto/logout-all.dto';
import type { SessionResponseDto } from '@/auth/interface/dto/session-response.dto';
import { CurrentUser } from '@/core/auth/decorators/current-user.decorator';
import { Public } from '@/core/auth/decorators/public.decorator';
import type { UserSession } from '@/core/auth/interfaces/user-session.interface';

@Controller({
  path: 'auth',
  version: '1',
})
export class AuthController {
  constructor(
    private readonly loginUseCase: LoginUseCase,
    private readonly refreshTokenUseCase: RefreshTokenUseCase,
    private readonly logoutUseCase: LogoutUseCase,
    private readonly getSessionsUseCase: GetSessionsUseCase,
    private readonly revokeSessionUseCase: RevokeSessionUseCase,
    private readonly logoutAllUseCase: LogoutAllUseCase,
    @InjectPinoLogger(AuthController.name)
    private readonly logger: PinoLogger,
  ) {}

  private getBaseCookieOptions() {
    return {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax' as const,
    };
  }

  private setAuthCookies(
    res: Response,
    tokens: {
      accessToken: string;
      refreshToken: string;
      accessTokenExpiresAt: Date;
      refreshTokenExpiresAt: Date;
    },
  ): void {
    const baseOptions = this.getBaseCookieOptions();

    res.cookie('accessToken', tokens.accessToken, {
      ...baseOptions,
      expires: tokens.accessTokenExpiresAt,
    });

    res.cookie('refreshToken', tokens.refreshToken, {
      ...baseOptions,
      expires: tokens.refreshTokenExpiresAt,
    });
  }

  private resolveRefreshToken(
    dto: RefreshTokenDto | undefined,
    req: Request,
  ): string | undefined {
    const cookieToken = (req.cookies as Record<string, unknown> | undefined)
      ?.refreshToken;
    const rawToken =
      dto?.refreshToken ??
      (typeof cookieToken === 'string' ? cookieToken : undefined);
    return rawToken && rawToken.length > 0 ? rawToken : undefined;
  }

  private resolveAccessToken(req: Request): string | undefined {
    const cookieToken = (req.cookies as Record<string, unknown> | undefined)
      ?.accessToken;
    if (typeof cookieToken === 'string' && cookieToken.length > 0) {
      return cookieToken;
    }

    const authHeader = req.headers?.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      return token.length > 0 ? token : undefined;
    }

    return undefined;
  }

  private clearAuthCookies(res: Response): void {
    const baseOptions = this.getBaseCookieOptions();
    res.clearCookie('accessToken', baseOptions);
    res.clearCookie('refreshToken', baseOptions);
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const rawUserAgent = req.headers['user-agent'];
    const rawDeviceName = req.headers['x-device-name'];
    const deviceName =
      dto.deviceName ??
      (typeof rawDeviceName === 'string' && rawDeviceName.trim().length > 0
        ? rawDeviceName.trim()
        : null);

    const result = await this.loginUseCase.execute(dto, {
      deviceName,
      ipAddress: req.ip ?? null,
      userAgent: typeof rawUserAgent === 'string' ? rawUserAgent : null,
    });

    this.setAuthCookies(res, result);

    return {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
    };
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Body() dto: RefreshTokenDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const refreshToken = this.resolveRefreshToken(dto, req);

    if (!refreshToken) {
      this.logger.error('Refresh token is required');
      throw new UnauthorizedException('Refresh token is required');
    }

    const rawUserAgent = req.headers?.['user-agent'];
    const result = await this.refreshTokenUseCase.execute(refreshToken, {
      ipAddress: req.ip ?? null,
      userAgent: typeof rawUserAgent === 'string' ? rawUserAgent : null,
    });

    this.setAuthCookies(res, result);

    return {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
    };
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Body() dto: RefreshTokenDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const accessToken = this.resolveAccessToken(req);
    const refreshToken = this.resolveRefreshToken(dto, req);

    await this.logoutUseCase.execute({
      accessToken,
      refreshToken,
    });

    this.clearAuthCookies(res);
  }

  @Get('sessions')
  @HttpCode(HttpStatus.OK)
  async getSessions(
    @CurrentUser() user: UserSession,
  ): Promise<SessionResponseDto[]> {
    return this.getSessionsUseCase.execute(user.sub, user.sid);
  }

  @Delete('sessions/:sessionId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revokeSession(
    @CurrentUser() user: UserSession,
    @Param('sessionId') sessionId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.revokeSessionUseCase.execute(user.sub, sessionId);

    if (user.sid && user.sid === sessionId) {
      this.clearAuthCookies(res);
    }
  }

  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logoutAll(
    @CurrentUser() user: UserSession,
    @Body() dto: LogoutAllDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const exceptCurrent = dto?.exceptCurrent ?? false;

    await this.logoutAllUseCase.execute({
      userId: user.sub,
      currentSid: user.sid,
      currentJti: user.jti,
      currentExp: user.exp,
      exceptCurrent,
    });

    if (!exceptCurrent) {
      this.clearAuthCookies(res);
    }
  }
}
