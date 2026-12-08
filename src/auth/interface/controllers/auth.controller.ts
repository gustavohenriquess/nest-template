import {
  Controller,
  Post,
  Body,
  HttpCode,
  HttpStatus,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { LoginUseCase } from '@/auth/application/use-cases/login.use-case';
import { LoginDto } from '@/auth/interface/dto/login.dto';
import { Public } from '@/core/auth/decorators/public.decorator';

@Controller({
  path: 'auth',
  version: '1',
})
export class AuthController {
  constructor(private readonly loginUseCase: LoginUseCase) {}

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

    const isProd = process.env.NODE_ENV === 'production';

    res.cookie('accessToken', result.accessToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      expires: result.accessTokenExpiresAt,
    });

    res.cookie('refreshToken', result.refreshToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      expires: result.refreshTokenExpiresAt,
    });

    return {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
    };
  }
}
