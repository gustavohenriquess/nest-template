import { createHmac } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { OidcProviderKey } from '@/auth/domain/oidc';

const AUDIENCE = 'oidc-transaction';

/** What the callback needs from its authorize request. */
export interface OidcTransaction {
  /** Consumed on the callback, so a replayed state is refused. */
  jti: string;
  provider: OidcProviderKey;
  state: string;
  nonce: string;
  codeVerifier: string;
  redirectPath: string | null;
}

/**
 * Seals the transaction into the oidc_tx cookie: a short-lived JWT, so no
 * server-side store (Redis is optional in this template) is needed.
 */
@Injectable()
export class OidcTransactionCodec {
  // A key of its own: the cookie must never verify as an access token
  private readonly secret: string;

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {
    this.secret = createHmac(
      'sha256',
      configService.getOrThrow<string>('JWT_SECRET'),
    )
      .update(AUDIENCE)
      .digest('base64url');
  }

  get ttlMs(): number {
    return this.configService.getOrThrow<number>('OIDC_TRANSACTION_TTL');
  }

  seal(transaction: OidcTransaction): string {
    return this.jwtService.sign(
      { ...transaction },
      {
        secret: this.secret,
        algorithm: 'HS256',
        audience: AUDIENCE,
        expiresIn: Math.ceil(this.ttlMs / 1000),
      },
    );
  }

  /** The transaction, or null when missing, tampered with or expired. */
  open(token: string | undefined): OidcTransaction | null {
    if (!token) return null;
    try {
      const { jti, provider, state, nonce, codeVerifier, redirectPath } =
        this.jwtService.verify<OidcTransaction>(token, {
          secret: this.secret,
          algorithms: ['HS256'],
          audience: AUDIENCE,
        });
      return { jti, provider, state, nonce, codeVerifier, redirectPath };
    } catch {
      return null;
    }
  }
}
