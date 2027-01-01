import type { ConfigService } from '@nestjs/config';
import { ClientSecretPost, type ClientAuth, type IDToken } from 'openid-client';
import {
  OidcLoginError,
  type OidcProviderKey,
  type VerifiedExternalIdentity,
  vouchesForEmail,
} from '@/auth/domain/oidc';
import { normalizeEmail } from '@/users/domain/value-objects/email';
import { appleClientSecret } from '@/auth/infrastructure/oidc/apple-client-secret';

// Tenant of personal Microsoft accounts (MSA), never accepted
const MICROSOFT_CONSUMERS_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';
const MICROSOFT_MULTI_TENANT = new Set(['organizations', 'common']);
// Hide My Email: a forwarding address unique to this app, never an account's
const APPLE_PRIVATE_RELAY_DOMAIN = '@privaterelay.appleid.com';

export interface OidcProviderSettings {
  issuer: URL;
  clientId: string;
  clientAuth: ClientAuth;
  authorizationParams: Record<string, string>;
  /** Checks the provider's own rules and maps the claims, or throws. */
  identify(claims: IDToken, form: URLSearchParams): VerifiedExternalIdentity;
}

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

// The claims every provider shares; Apple sends email_verified as a string
function standardIdentity(
  provider: OidcProviderKey,
  claims: IDToken,
): VerifiedExternalIdentity {
  const email = text(claims.email);
  return {
    provider,
    subject: claims.sub,
    email: email && normalizeEmail(email),
    emailVerified:
      claims.email_verified === true || claims.email_verified === 'true',
    name: text(claims.name),
    tenantId: null,
    trustsEmail: true,
  };
}

// Apple posts the name only on the first login, in the unsigned `user` field:
// used for the name alone, never for the e-mail or the identity
function appleName(form: URLSearchParams): string | null {
  try {
    const { name } = JSON.parse(form.get('user') ?? '{}') as {
      name?: { firstName?: unknown; lastName?: unknown };
    };
    return text(
      [text(name?.firstName), text(name?.lastName)].filter(Boolean).join(' '),
    );
  } catch {
    return null;
  }
}

/** The settings of an enabled provider, read from the validated env. */
export function oidcProviderSettings(
  provider: OidcProviderKey,
  config: ConfigService,
): OidcProviderSettings {
  const get = (key: string) => config.getOrThrow<string>(key);
  switch (provider) {
    case 'google':
      return {
        issuer: new URL('https://accounts.google.com'),
        clientId: get('OIDC_GOOGLE_CLIENT_ID'),
        clientAuth: ClientSecretPost(get('OIDC_GOOGLE_CLIENT_SECRET')),
        authorizationParams: {
          scope: 'openid email profile',
          prompt: 'select_account',
        },
        identify: (claims) => {
          const identity = standardIdentity(provider, claims);
          return {
            ...identity,
            trustsEmail: vouchesForEmail(provider, identity.email),
          };
        },
      };
    case 'google-workspace': {
      const domains = config.getOrThrow<string[]>(
        'OIDC_GOOGLE_WORKSPACE_ALLOWED_DOMAINS',
      );
      return {
        issuer: new URL('https://accounts.google.com'),
        clientId: get('OIDC_GOOGLE_WORKSPACE_CLIENT_ID'),
        clientAuth: ClientSecretPost(
          get('OIDC_GOOGLE_WORKSPACE_CLIENT_SECRET'),
        ),
        authorizationParams: {
          scope: 'openid email profile',
          prompt: 'select_account',
          // Only a hint for the account chooser; the hd claim is what counts
          hd: domains.length === 1 ? domains[0] : '*',
        },
        identify: (claims) => {
          const hd = text(claims.hd)?.toLowerCase();
          if (!hd || !domains.includes(hd)) {
            throw new OidcLoginError('domain_not_allowed');
          }
          return { ...standardIdentity(provider, claims), tenantId: hd };
        },
      };
    }
    case 'apple': {
      const key = {
        teamId: get('OIDC_APPLE_TEAM_ID'),
        clientId: get('OIDC_APPLE_CLIENT_ID'),
        keyId: get('OIDC_APPLE_KEY_ID'),
        privateKey: get('OIDC_APPLE_PRIVATE_KEY'),
      };
      return {
        issuer: new URL('https://appleid.apple.com'),
        clientId: key.clientId,
        clientAuth: (_as, _client, body) => {
          body.set('client_id', key.clientId);
          body.set('client_secret', appleClientSecret(key));
        },
        // Apple requires form_post when the name or e-mail scope is asked
        authorizationParams: {
          scope: 'openid email name',
          response_mode: 'form_post',
        },
        identify: (claims, form) => {
          const identity = standardIdentity(provider, claims);
          return {
            ...identity,
            name: appleName(form),
            // A relay address is never linked to an existing account by e-mail
            trustsEmail: !identity.email?.endsWith(APPLE_PRIVATE_RELAY_DOMAIN),
          };
        },
      };
    }
    case 'microsoft': {
      const tenant = get('OIDC_MICROSOFT_TENANT');
      const multiTenant = MICROSOFT_MULTI_TENANT.has(tenant);
      const allowed = config.get<string[]>('OIDC_MICROSOFT_ALLOWED_TENANT_IDS');
      return {
        // openid-client checks iss against this issuer; for organizations and
        // common it swaps the {tenantid} of the metadata for the token's tid
        issuer: new URL(`https://login.microsoftonline.com/${tenant}/v2.0`),
        clientId: get('OIDC_MICROSOFT_CLIENT_ID'),
        clientAuth: ClientSecretPost(get('OIDC_MICROSOFT_CLIENT_SECRET')),
        authorizationParams: { scope: 'openid email profile' },
        identify: (claims) => {
          const tid = text(claims.tid)?.toLowerCase();
          const oid = text(claims.oid);
          if (!tid || !oid) {
            throw new OidcLoginError('invalid_token');
          }
          const tenantAllowed = multiTenant
            ? allowed?.includes('*') || allowed?.includes(tid)
            : tid === tenant;
          if (tid === MICROSOFT_CONSUMERS_TENANT || !tenantAllowed) {
            throw new OidcLoginError('tenant_not_allowed');
          }
          const email = text(claims.email) ?? text(claims.preferred_username);
          return {
            provider,
            // oid is the user in its tenant; sub changes per application
            subject: `${tid}:${oid}`,
            email: email?.includes('@') ? normalizeEmail(email) : null,
            // Entra ID does not verify the e-mail claim (nOAuth)
            emailVerified: false,
            name: text(claims.name),
            tenantId: tid,
            trustsEmail: false,
          };
        },
      };
    }
  }
}
