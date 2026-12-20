import {
  Controller,
  Post,
  Body,
  HttpCode,
  HttpStatus,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { LoginUseCase } from '@/auth/application/use-cases/login.use-case';
import { RefreshTokenUseCase } from '@/auth/application/use-cases/refresh-token.use-case';
import { LogoutUseCase } from '@/auth/application/use-cases/logout.use-case';
import { LoginDto } from '@/auth/interface/dto/login.dto';
import { RefreshTokenDto } from '@/auth/interface/dto/refresh-token.dto';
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
    const result = await this.loginUseCase.execute(dto, {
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
      throw new UnauthorizedException('Refresh token is required');
    }

    const result = await this.refreshTokenUseCase.execute(refreshToken);

    this.setAuthCookies(res, result);

    return {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
    };
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @CurrentUser() user: UserSession,
    @Body() dto: RefreshTokenDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const refreshToken = this.resolveRefreshToken(dto, req);

    await this.logoutUseCase.execute({
      jti: user.jti,
      exp: user.exp,
      refreshToken,
    });

    this.clearAuthCookies(res);
  }
}
