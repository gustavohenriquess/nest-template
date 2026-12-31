export const OIDC_PROVIDERS = [
  'google',
  'google-workspace',
  'apple',
  'microsoft',
] as const;
export type OidcProviderKey = (typeof OIDC_PROVIDERS)[number];

/**
 * Providers that vouch for the e-mail (email_verified). An account whose only
 * identities come from the others (Entra ID) never proved its e-mail.
 */
export const EMAIL_VOUCHING_PROVIDERS: readonly string[] = [
  'google',
  'google-workspace',
  'apple',
];

/** Every login method, in the order GET /auth/providers lists them. */
export const LOGIN_METHODS = ['password', ...OIDC_PROVIDERS] as const;
export type LoginMethod = (typeof LOGIN_METHODS)[number];

/** Sent to OIDC_ERROR_REDIRECT_URL as ?error=<code>. */
export type OidcErrorCode =
  | 'access_denied'
  | 'invalid_state'
  | 'invalid_token'
  | 'domain_not_allowed'
  | 'tenant_not_allowed'
  | 'email_not_verified'
  | 'account_not_found'
  | 'inactive_user'
  | 'provider_unavailable';

export class OidcLoginError extends Error {
  constructor(
    readonly reason: OidcErrorCode,
    readonly userId: string | null = null,
  ) {
    super(reason);
    this.name = 'OidcLoginError';
  }
}

/** The ID token claims a provider vouched for, after its own checks. */
export interface VerifiedExternalIdentity {
  provider: OidcProviderKey;
  subject: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  tenantId: string | null;
  /**
   * The provider vouches for the e-mail (email_verified): only then may a
   * first login link to, or create, the account with that e-mail by it.
   * Entra ID does not; its users are vouched for by the allowed tenant.
   */
  trustsEmail: boolean;
}
