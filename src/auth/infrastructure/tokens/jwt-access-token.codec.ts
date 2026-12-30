import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { AccessTokenCodec } from '@/auth/application/ports/access-token-codec.port';

@Injectable()
export class JwtAccessTokenCodec implements AccessTokenCodec {
  constructor(private readonly jwtService: JwtService) {}

  sign(payload: Record<string, unknown>): string {
    return this.jwtService.sign(payload);
  }

  verify<T extends object = Record<string, unknown>>(token: string): T {
    return this.jwtService.verify<T>(token);
  }

  decode<T = Record<string, unknown>>(token: string): T | null {
    return this.jwtService.decode<T | null>(token);
  }
}
