import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { generateOpaqueToken } from '@/core/utils/opaque-token.helper';
import {
  REFRESH_TOKEN_REPOSITORY,
  type RefreshTokenRepository,
  type RefreshTokenRotationInput,
} from '@/auth/domain/repositories';
import { User } from '@/users/domain/entities/user.entity';
import {
  ACCESS_TOKEN_CODEC,
  type AccessTokenCodec,
} from '@/auth/application/ports/access-token-codec.port';
import {
  AUTH_TOKEN_TTL,
  type AuthTokenTtl,
} from '@/auth/domain/auth-token-ttl';

export interface IssuedAuthTokens {
  jti: string;
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: Date;
  refreshTokenExpiresAt: Date;
}

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function setByPath(
  target: Record<string, unknown>,
  path: string,
  value: unknown,
): void {
  const segments = path.split('.').filter(Boolean);
  if (segments.length === 0 || segments.some((key) => UNSAFE_KEYS.has(key))) {
    return;
  }

  let current = target;
  for (let index = 0; index < segments.length - 1; index++) {
    const key = segments[index];
    const next = current[key];
    if (typeof next !== 'object' || next === null || Array.isArray(next)) {
      current[key] = {};
    }
    current = current[key] as Record<string, unknown>;
  }

  current[segments[segments.length - 1]] = value;
}

@Injectable()
export class TokenIssuerService {
  constructor(
    @Inject(ACCESS_TOKEN_CODEC)
    private readonly accessTokenCodec: AccessTokenCodec,
    private readonly configService: ConfigService,
    @Inject(REFRESH_TOKEN_REPOSITORY)
    private readonly refreshTokenRepository: RefreshTokenRepository,
    @Inject(AUTH_TOKEN_TTL)
    private readonly tokenTtl: AuthTokenTtl,
  ) {}

  /**
   * Generates a new JWT access token (with jti and role/permission claims)
   * and a persisted opaque refresh token pair for the authenticated user.
   */
  async issue(params: {
    user: User;
    sessionId: string;
    jti?: string;
    persistToken?: (newToken: RefreshTokenRotationInput) => Promise<void>;
  }): Promise<IssuedAuthTokens> {
    const { user, sessionId, jti: providedJti, persistToken } = params;

    const rolesPath =
      this.configService.get<string>('AUTH_ROLES_CLAIM_PATH') || 'roles';
    const permissionsPath =
      this.configService.get<string>('AUTH_PERMISSIONS_CLAIM_PATH') ||
      'permissions';

    const roleNames = user.roles ? user.roles.map((role) => role.name) : [];
    const rolePermissions = user.roles
      ? user.roles.flatMap(
          (role) =>
            role.permissions?.map((permission) => permission.name) || [],
        )
      : [];
    const directPermissions = user.permissions
      ? user.permissions.map((permission) => permission.name)
      : [];

    const allPermissions = Array.from(
      new Set([...rolePermissions, ...directPermissions]),
    );

    const jti = providedJti ?? randomUUID();
    const payload: Record<string, unknown> = {
      sub: user.id.toString(),
      email: user.email,
      jti,
      sid: sessionId,
    };
    setByPath(payload, rolesPath, roleNames);
    setByPath(payload, permissionsPath, allPermissions);

    const accessToken = this.accessTokenCodec.sign(payload);
    const decoded = this.accessTokenCodec.decode<{ exp?: number }>(accessToken);
    const accessTokenExpiresAt = decoded?.exp
      ? new Date(decoded.exp * 1000)
      : new Date(Date.now() + this.tokenTtl.accessTokenMs);

    const refreshTokenExpiresAt = new Date(
      Date.now() + this.tokenTtl.refreshTokenMs,
    );
    const { rawToken: refreshToken, tokenHash: refreshTokenHash } =
      generateOpaqueToken();

    if (persistToken) {
      await persistToken({
        tokenHash: refreshTokenHash,
        userId: user.id.toString(),
        sessionId,
        jti,
        expiresAt: refreshTokenExpiresAt,
      });
    } else {
      await this.refreshTokenRepository.create(
        refreshTokenHash,
        user.id.toString(),
        jti,
        refreshTokenExpiresAt,
        sessionId,
      );
    }

    return {
      jti,
      accessToken,
      refreshToken,
      accessTokenExpiresAt,
      refreshTokenExpiresAt,
    };
  }
}
