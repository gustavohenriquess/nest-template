import { timingSafeEqual } from 'node:crypto';
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { API_KEY_ENV_KEY } from '@/core/auth/decorators/api-key.decorator';

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly configService: ConfigService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const envVarName = this.reflector.getAllAndOverride<string | undefined>(
      API_KEY_ENV_KEY,
      [context.getHandler(), context.getClass()],
    );

    // Global guard: only routes marked with @ApiKey() are checked
    if (envVarName === undefined) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const providedKey = request.headers['x-api-key'];
    const expectedKey = envVarName
      ? this.configService.get<string>(envVarName)
      : undefined;

    if (!expectedKey || typeof providedKey !== 'string') {
      throw new UnauthorizedException('Invalid or missing API key');
    }

    const providedBuffer = Buffer.from(providedKey);
    const expectedBuffer = Buffer.from(expectedKey);

    if (
      providedBuffer.length !== expectedBuffer.length ||
      !timingSafeEqual(providedBuffer, expectedBuffer)
    ) {
      throw new UnauthorizedException('Invalid or missing API key');
    }

    return true;
  }
}
