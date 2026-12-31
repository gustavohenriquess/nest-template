import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AuthorizationResponseError,
  ClientError,
  type Configuration,
  authorizationCodeGrant,
  buildAuthorizationUrl,
  calculatePKCECodeChallenge,
  discovery,
  randomNonce,
  randomPKCECodeVerifier,
  randomState,
} from 'openid-client';
import {
  OidcLoginError,
  type OidcProviderKey,
  type VerifiedExternalIdentity,
} from '@/auth/domain/oidc';
import {
  type OidcProviderSettings,
  oidcProviderSettings,
} from '@/auth/infrastructure/oidc/oidc-providers';
import type { OidcTransaction } from '@/auth/infrastructure/oidc/oidc-transaction.codec';
import {
  DISTRIBUTED_LOCK,
  type DistributedLock,
} from '@/core/interfaces/distributed-lock.interface';

const UNAVAILABLE_CODES = new Set(['OAUTH_TIMEOUT', 'OAUTH_ABORT']);

// The provider said no (the user cancelled), could not be reached, or sent
// a response or ID token that failed a check
function toLoginError(error: unknown): OidcLoginError {
  if (error instanceof AuthorizationResponseError) {
    return new OidcLoginError('access_denied');
  }
  if (
    error instanceof ClientError &&
    (UNAVAILABLE_CODES.has(error.code ?? '') ||
      error.cause instanceof TypeError)
  ) {
    return new OidcLoginError('provider_unavailable');
  }
  return new OidcLoginError('invalid_token');
}

/** Authorization code + PKCE + state + nonce against the OIDC providers. */
@Injectable()
export class OidcClientService {
  // Discovery runs on the first login of each provider, not at boot
  private readonly configurations = new Map<
    OidcProviderKey,
    Promise<Configuration>
  >();

  constructor(
    private readonly configService: ConfigService,
    @Optional()
    @Inject(DISTRIBUTED_LOCK)
    private readonly store?: DistributedLock,
  ) {}

  async authorize(
    provider: OidcProviderKey,
    redirectPath: string | null,
  ): Promise<{ url: URL; transaction: OidcTransaction }> {
    const settings = oidcProviderSettings(provider, this.configService);
    const configuration = await this.configuration(provider, settings);
    const transaction: OidcTransaction = {
      jti: randomUUID(),
      provider,
      state: randomState(),
      nonce: randomNonce(),
      codeVerifier: randomPKCECodeVerifier(),
      redirectPath,
    };
    const url = buildAuthorizationUrl(configuration, {
      ...settings.authorizationParams,
      redirect_uri: this.callbackUrl(provider).href,
      state: transaction.state,
      nonce: transaction.nonce,
      code_challenge: await calculatePKCECodeChallenge(
        transaction.codeVerifier,
      ),
      code_challenge_method: 'S256',
    });
    return { url, transaction };
  }

  /** Exchanges the code and validates the ID token (signature, iss, aud, exp, nonce). */
  async verify(
    provider: OidcProviderKey,
    params: URLSearchParams,
    transaction: OidcTransaction | null,
  ): Promise<VerifiedExternalIdentity> {
    if (
      transaction?.provider !== provider ||
      params.get('state') !== transaction.state
    ) {
      throw new OidcLoginError('invalid_state');
    }
    await this.consume(transaction);
    const settings = oidcProviderSettings(provider, this.configService);
    const configuration = await this.configuration(provider, settings);
    const currentUrl = this.callbackUrl(provider);
    params.forEach((value, key) => currentUrl.searchParams.append(key, value));
    const tokens = await authorizationCodeGrant(configuration, currentUrl, {
      pkceCodeVerifier: transaction.codeVerifier,
      expectedState: transaction.state,
      expectedNonce: transaction.nonce,
      idTokenExpected: true,
    }).catch((error: unknown) => {
      throw toLoginError(error);
    });
    // idTokenExpected: the grant fails without a valid ID token
    return settings.identify(tokens.claims()!, params);
  }

  // Single use: SET NX PX in Redis for as long as the transaction lives, so a
  // replayed state is refused. shortcut: without Redis (CACHE_ENABLED=false)
  // or when it fails nothing is recorded, and only the single-use code and
  // the PKCE verifier stop a replay; turn the cache on to close it
  private async consume(transaction: OidcTransaction): Promise<void> {
    const consumed = await this.store?.acquireLock(
      `oidc:tx:${transaction.jti}`,
      this.configService.getOrThrow<number>('OIDC_TRANSACTION_TTL'),
    );
    if (consumed === false) {
      throw new OidcLoginError('invalid_state');
    }
  }

  // Built from OIDC_CALLBACK_BASE_URL, not the request: behind a proxy the
  // request URL is not the redirect_uri registered at the provider
  private callbackUrl(provider: OidcProviderKey): URL {
    const base = this.configService
      .getOrThrow<string>('OIDC_CALLBACK_BASE_URL')
      .replace(/\/+$/, '');
    return new URL(`${base}/api/v1/auth/oidc/${provider}/callback`);
  }

  private configuration(
    provider: OidcProviderKey,
    settings: OidcProviderSettings,
  ): Promise<Configuration> {
    let configuration = this.configurations.get(provider);
    if (!configuration) {
      const timeout = Math.ceil(
        this.configService.getOrThrow<number>('OIDC_HTTP_TIMEOUT_MS') / 1000,
      );
      // The timeout also applies to every later request of the configuration
      configuration = discovery(
        settings.issuer,
        settings.clientId,
        undefined,
        settings.clientAuth,
        { timeout },
      );
      // A failed discovery is retried on the next login
      configuration.catch(() => this.configurations.delete(provider));
      this.configurations.set(provider, configuration);
    }
    return configuration.catch(() => {
      throw new OidcLoginError('provider_unavailable');
    });
  }
}
