import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import type { AccessTokenVerifier } from '@/core/auth/interfaces/access-token-verifier.interface';
import type { UserSession } from '@/core/auth/interfaces/user-session.interface';
import { extractAccessToken } from './access-token.extractor';
import { JwtStrategy } from './jwt.strategy';
import {
  getVerifiedAccessToken,
  setVerifiedAccessToken,
} from '@/auth/domain/verified-access-token';

@Injectable()
export class JwtAccessTokenVerifier implements AccessTokenVerifier {
  constructor(
    private readonly jwtService: JwtService,
    private readonly jwtStrategy: JwtStrategy,
  ) {}

  async verify(request: Request): Promise<UserSession | null> {
    const verified = getVerifiedAccessToken(request);
    if (verified) {
      return 'session' in verified ? verified.session : null;
    }

    const token = extractAccessToken(request);
    if (!token) {
      return null;
    }

    let payload: Record<string, unknown>;
    try {
      payload =
        await this.jwtService.verifyAsync<Record<string, unknown>>(token);
    } catch {
      // Bad signature or expired: anonymous. Not stored, re-checking it
      // costs no database call
      return null;
    }

    try {
      // Same checks as the authentication flow: payload and blacklist
      const session = await this.jwtStrategy.validate(payload);
      setVerifiedAccessToken(request, { session });
      return session;
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        setVerifiedAccessToken(request, { rejection: error });
      }
      // Revoked, bad payload or blacklist unavailable: anonymous. An
      // infrastructure error is not stored, so JwtAuthGuard runs the full
      // check again instead of trusting this attempt
      return null;
    }
  }
}
