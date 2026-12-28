import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import type { AccessTokenVerifier } from '@/core/auth/interfaces/access-token-verifier.interface';
import type { UserSession } from '@/core/auth/interfaces/user-session.interface';
import { extractAccessToken } from './access-token.extractor';
import { JwtStrategy } from './jwt.strategy';

@Injectable()
export class JwtAccessTokenVerifier implements AccessTokenVerifier {
  constructor(
    private readonly jwtService: JwtService,
    private readonly jwtStrategy: JwtStrategy,
  ) {}

  async verify(request: Request): Promise<UserSession | null> {
    const token = extractAccessToken(request);
    if (!token) {
      return null;
    }

    try {
      const payload =
        await this.jwtService.verifyAsync<Record<string, unknown>>(token);
      // Same checks as the authentication flow: payload and blacklist
      return await this.jwtStrategy.validate(payload);
    } catch {
      return null;
    }
  }
}
