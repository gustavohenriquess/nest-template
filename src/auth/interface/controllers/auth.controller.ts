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
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { LoginUseCase } from '@/auth/application/use-cases/login.use-case';
import { RefreshTokenUseCase } from '@/auth/application/use-cases/refresh-token.use-case';
import { LogoutUseCase } from '@/auth/application/use-cases/logout.use-case';
import { GetSessionsUseCase } from '@/auth/application/use-cases/get-sessions.use-case';
import { RevokeSessionUseCase } from '@/auth/application/use-cases/revoke-session.use-case';
import { LogoutAllUseCase } from '@/auth/application/use-cases/logout-all.use-case';
import { extractAccessToken } from '@/auth/infrastructure/strategies/access-token.extractor';
import { LoginDto } from '@/auth/interface/dto/login.dto';
import { RefreshTokenDto } from '@/auth/interface/dto/refresh-token.dto';
import { LogoutAllDto } from '@/auth/interface/dto/logout-all.dto';
import { SessionIdParamDto } from '@/auth/interface/dto/session-id-param.dto';
import { ApiEnvelopedResponse } from '@/core/decorators/api-enveloped-response.decorator';
import { AuthTokensResponseDto } from '@/auth/interface/dto/auth-tokens-response.dto';
import { SessionResponseDto } from '@/auth/interface/dto/session-response.dto';
import { CurrentUser } from '@/core/auth/decorators/current-user.decorator';
import { Public } from '@/core/auth/decorators/public.decorator';
import type { UserSession } from '@/core/auth/interfaces/user-session.interface';

// Only refresh and logout read the refresh token, so the browser sends it to
// the auth routes alone (global prefix 'api' + URI version 'v1')
const REFRESH_COOKIE_PATH = '/api/v1/auth';
// Cookies set before the path restriction live on '/', so they get cleared too
const LEGACY_COOKIE_PATH = '/';

@ApiTags('Auth')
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
    private readonly configService: ConfigService,
  ) {}

  private getBaseCookieOptions(): {
    httpOnly: boolean;
    secure: boolean;
    sameSite: 'lax';
  } {
    return {
      httpOnly: true,
      secure: this.configService.get<string>('NODE_ENV') === 'production',
      sameSite: 'lax' as const,
    };
  }

  // Off by default: the refresh token travels only in the HttpOnly cookie.
  // On (e.g. mobile clients without cookies): login and refresh also return
  // it in the body, and refresh and logout also read it from the body
  private refreshTokenInBody(): boolean {
    return (
      this.configService.get<boolean>('AUTH_REFRESH_TOKEN_IN_BODY') === true
    );
  }

  private toTokensResponse(tokens: {
    accessToken: string;
    refreshToken: string;
  }): AuthTokensResponseDto {
    return this.refreshTokenInBody()
      ? { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken }
      : { accessToken: tokens.accessToken };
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

    res.clearCookie('refreshToken', {
      ...baseOptions,
      path: LEGACY_COOKIE_PATH,
    });
    res.cookie('refreshToken', tokens.refreshToken, {
      ...baseOptions,
      path: REFRESH_COOKIE_PATH,
      expires: tokens.refreshTokenExpiresAt,
    });
  }

  private resolveRefreshToken(
    dto: RefreshTokenDto | undefined,
    req: Request,
  ): string | undefined {
    const cookieToken = (req.cookies as Record<string, unknown> | undefined)
      ?.refreshToken;
    const bodyToken = this.refreshTokenInBody() ? dto?.refreshToken : undefined;
    const rawToken =
      bodyToken ?? (typeof cookieToken === 'string' ? cookieToken : undefined);
    return rawToken && rawToken.length > 0 ? rawToken : undefined;
  }

  private clearAuthCookies(res: Response): void {
    const baseOptions = this.getBaseCookieOptions();
    res.clearCookie('accessToken', baseOptions);
    res.clearCookie('refreshToken', {
      ...baseOptions,
      path: REFRESH_COOKIE_PATH,
    });
    res.clearCookie('refreshToken', {
      ...baseOptions,
      path: LEGACY_COOKIE_PATH,
    });
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Log in and open a device session' })
  @ApiEnvelopedResponse(AuthTokensResponseDto)
  @ApiResponse({ status: 401, description: 'Incorrect email or password' })
  @ApiResponse({ status: 403, description: 'Inactive or pending user' })
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthTokensResponseDto> {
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

    return this.toTokensResponse(result);
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Rotate the refresh token',
    description:
      'Reads the refreshToken cookie. The body refreshToken is read only when AUTH_REFRESH_TOKEN_IN_BODY=true.',
  })
  @ApiEnvelopedResponse(AuthTokensResponseDto)
  @ApiResponse({
    status: 401,
    description: 'Missing, invalid, expired or reused refresh token',
  })
  @ApiResponse({ status: 403, description: 'Inactive or pending user' })
  async refresh(
    @Body() dto: RefreshTokenDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthTokensResponseDto> {
    const refreshToken = this.resolveRefreshToken(dto, req);

    if (!refreshToken) {
      throw new UnauthorizedException('Refresh token is required');
    }

    const rawUserAgent = req.headers?.['user-agent'];
    const result = await this.refreshTokenUseCase.execute(refreshToken, {
      ipAddress: req.ip ?? null,
      userAgent: typeof rawUserAgent === 'string' ? rawUserAgent : null,
    });

    this.setAuthCookies(res, result);

    return this.toTokensResponse(result);
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Log out the current device session' })
  @ApiResponse({ status: 204, description: 'Logged out' })
  @ApiResponse({ status: 401, description: 'No valid token provided' })
  @ApiBearerAuth()
  @ApiCookieAuth()
  async logout(
    @Body() dto: RefreshTokenDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const accessToken = extractAccessToken(req) ?? undefined;
    const refreshToken = this.resolveRefreshToken(dto, req);

    await this.logoutUseCase.execute({
      accessToken,
      refreshToken,
    });

    this.clearAuthCookies(res);
  }

  @Get('sessions')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List active sessions of the current user' })
  @ApiEnvelopedResponse(SessionResponseDto, HttpStatus.OK, { isArray: true })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiBearerAuth()
  @ApiCookieAuth()
  async getSessions(
    @CurrentUser() user: UserSession,
  ): Promise<SessionResponseDto[]> {
    return this.getSessionsUseCase.execute(user.sub, user.sid);
  }

  @Delete('sessions/:sessionId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Revoke one session of the current user' })
  @ApiResponse({ status: 204, description: 'Session revoked' })
  @ApiResponse({ status: 400, description: 'Session ID is not a UUID' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Session not found' })
  @ApiBearerAuth()
  @ApiCookieAuth()
  async revokeSession(
    @CurrentUser() user: UserSession,
    @Param() { sessionId }: SessionIdParamDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.revokeSessionUseCase.execute(user.sub, sessionId);

    if (user.sid && user.sid === sessionId) {
      this.clearAuthCookies(res);
    }
  }

  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Revoke all sessions of the current user' })
  @ApiResponse({ status: 204, description: 'Sessions revoked' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiBearerAuth()
  @ApiCookieAuth()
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
