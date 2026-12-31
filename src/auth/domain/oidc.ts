export const OIDC_PROVIDERS = [
  'google',
  'google-workspace',
  'apple',
  'microsoft',
] as const;
export type OidcProviderKey = (typeof OIDC_PROVIDERS)[number];

/**
 * Providers that assert email_verified. An account whose only identities come
 * from the others (Entra ID) never proved its e-mail.
 */
export const EMAIL_VOUCHING_PROVIDERS: readonly string[] = [
  'google',
  'google-workspace',
  'apple',
];

// A Google consumer account can carry any address, verified once when the
// account was made: only a Gmail address is the account itself. Company
// addresses come in through Google Workspace, checked by hd
const GMAIL_DOMAIN = '@gmail.com';

/**
 * Whether an identity of this provider proves the user owns its e-mail now,
 * so the account may be joined by that e-mail.
 */
export function vouchesForEmail(
  provider: string,
  email: string | null,
): boolean {
  if (provider === 'google') return email?.endsWith(GMAIL_DOMAIN) ?? false;
  return EMAIL_VOUCHING_PROVIDERS.includes(provider);
}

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
   * The e-mail proves who the user is (vouchesForEmail): only then may a
   * first login link to the account with that e-mail. False for Entra ID,
   * a Google address outside Gmail and an Apple relay address.
   */
  trustsEmail: boolean;
}
