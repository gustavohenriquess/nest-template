import { generateKeyPairSync } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import type { IDToken } from 'openid-client';
import { type OidcLoginError } from '@/auth/domain/oidc';
import { oidcProviderSettings } from './oidc-providers';

const TENANT = '11111111-1111-1111-1111-111111111111';
const OTHER_TENANT = '22222222-2222-2222-2222-222222222222';
const appleKey = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  .privateKey.export({ type: 'pkcs8', format: 'pem' })
  .toString();

const configWith = (values: Record<string, unknown>) =>
  ({
    get: (key: string) => values[key],
    getOrThrow: (key: string) => {
      if (values[key] === undefined) throw new Error(`missing ${key}`);
      return values[key];
    },
  }) as unknown as ConfigService;

const env = {
  OIDC_GOOGLE_CLIENT_ID: 'google-client',
  OIDC_GOOGLE_CLIENT_SECRET: 'google-secret',
  OIDC_GOOGLE_WORKSPACE_CLIENT_ID: 'ws-client',
  OIDC_GOOGLE_WORKSPACE_CLIENT_SECRET: 'ws-secret',
  OIDC_GOOGLE_WORKSPACE_ALLOWED_DOMAINS: ['acme.com'],
  OIDC_APPLE_CLIENT_ID: 'com.acme.web',
  OIDC_APPLE_TEAM_ID: 'TEAM',
  OIDC_APPLE_KEY_ID: 'KEY',
  OIDC_APPLE_PRIVATE_KEY: appleKey,
  OIDC_MICROSOFT_CLIENT_ID: 'ms-client',
  OIDC_MICROSOFT_CLIENT_SECRET: 'ms-secret',
  OIDC_MICROSOFT_TENANT: TENANT,
};
const config = configWith(env);

const claims = (extra: Record<string, unknown> = {}) =>
  ({
    iss: 'https://issuer',
    aud: 'client',
    iat: 0,
    exp: 0,
    sub: 'sub-1',
    ...extra,
  }) as IDToken;
const noForm = new URLSearchParams();
const reasonOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return (error as OidcLoginError).reason;
  }
  return null;
};

describe('oidcProviderSettings', () => {
  describe('google', () => {
    const google = oidcProviderSettings('google', config);

    it('should use the Google issuer, the client secret and the profile scopes', () => {
      const body = new URLSearchParams();
      google.clientAuth(
        {} as never,
        { client_id: 'google-client' },
        body,
        new Headers(),
      );

      expect(google.issuer.href).toBe('https://accounts.google.com/');
      expect(google.clientId).toBe('google-client');
      expect(body.get('client_secret')).toBe('google-secret');
      expect(google.authorizationParams).toEqual({
        scope: 'openid email profile',
        prompt: 'select_account',
      });
    });

    it('should map the standard claims, normalizing the e-mail', () => {
      expect(
        google.identify(
          claims({
            email: ' Ana@Gmail.COM ',
            email_verified: true,
            name: ' Ana ',
          }),
          noForm,
        ),
      ).toEqual({
        provider: 'google',
        subject: 'sub-1',
        email: 'ana@gmail.com',
        emailVerified: true,
        name: 'Ana',
        tenantId: null,
        trustsEmail: true,
      });
    });

    // A consumer account on another address proved it once, at sign-up;
    // company addresses come in through Workspace, checked by hd
    it.each([
      ['ana@acme.com', false],
      ['ana@gmail.com.evil.test', false],
      ['ana@googlemail.com', false],
      [undefined, false],
    ])(
      'should trust only a Gmail address for linking: %s',
      (email, trusted) => {
        expect(
          google.identify(claims({ email, email_verified: true }), noForm)
            .trustsEmail,
        ).toBe(trusted);
      },
    );

    it('should treat missing or blank claims as absent and only true as verified', () => {
      expect(
        google.identify(
          claims({ email: '  ', email_verified: 'yes', name: 1 }),
          noForm,
        ),
      ).toMatchObject({ email: null, emailVerified: false, name: null });
      expect(
        google.identify(claims({ email_verified: 'true' }), noForm)
          .emailVerified,
      ).toBe(true);
    });
  });

  describe('google-workspace', () => {
    it('should hint the only domain and accept an allowed hd claim in any case', () => {
      const workspace = oidcProviderSettings('google-workspace', config);

      expect(workspace.authorizationParams.hd).toBe('acme.com');
      expect(
        workspace.identify(
          claims({ hd: 'ACME.com', email: 'a@acme.com' }),
          noForm,
        ),
      ).toMatchObject({ provider: 'google-workspace', tenantId: 'acme.com' });
    });

    it('should hint any domain when more than one is allowed', () => {
      const workspace = oidcProviderSettings(
        'google-workspace',
        configWith({
          ...env,
          OIDC_GOOGLE_WORKSPACE_ALLOWED_DOMAINS: ['a.com', 'b.com'],
        }),
      );
      expect(workspace.authorizationParams.hd).toBe('*');
      expect(workspace.identify(claims({ hd: 'b.com' }), noForm).tenantId).toBe(
        'b.com',
      );
    });

    it('should refuse a token without hd or with another domain', () => {
      const workspace = oidcProviderSettings('google-workspace', config);
      expect(
        reasonOf(() =>
          workspace.identify(claims({ email: 'a@acme.com' }), noForm),
        ),
      ).toBe('domain_not_allowed');
      expect(
        reasonOf(() => workspace.identify(claims({ hd: 'evil.com' }), noForm)),
      ).toBe('domain_not_allowed');
    });
  });

  describe('apple', () => {
    const apple = oidcProviderSettings('apple', config);

    it('should ask for form_post and sign a fresh client secret per request', () => {
      const body = new URLSearchParams();
      apple.clientAuth(
        {} as never,
        { client_id: 'com.acme.web' },
        body,
        new Headers(),
      );

      expect(apple.issuer.href).toBe('https://appleid.apple.com/');
      expect(apple.authorizationParams).toEqual({
        scope: 'openid email name',
        response_mode: 'form_post',
      });
      expect(body.get('client_id')).toBe('com.acme.web');
      expect(body.get('client_secret')?.split('.')).toHaveLength(3);
    });

    it('should take the name from the first post, never the e-mail', () => {
      const form = new URLSearchParams({
        user: JSON.stringify({
          name: { firstName: 'Ana', lastName: 'Silva' },
          email: 'spoofed@evil.com',
        }),
      });
      expect(
        apple.identify(
          claims({ email: 'ana@icloud.com', email_verified: 'true' }),
          form,
        ),
      ).toMatchObject({
        name: 'Ana Silva',
        email: 'ana@icloud.com',
        emailVerified: true,
      });
    });

    it('should never link a private relay e-mail by e-mail', () => {
      expect(
        apple.identify(
          claims({
            email: 'x1@privaterelay.appleid.com',
            email_verified: true,
          }),
          noForm,
        ),
      ).toMatchObject({
        trustsEmail: false,
        email: 'x1@privaterelay.appleid.com',
      });
      expect(
        apple.identify(claims({ email: 'a@icloud.com' }), noForm).trustsEmail,
      ).toBe(true);
      expect(apple.identify(claims(), noForm).trustsEmail).toBe(true);
    });

    it.each([
      ['no user field', new URLSearchParams()],
      ['invalid JSON', new URLSearchParams({ user: '{' })],
      ['no name', new URLSearchParams({ user: '{}' })],
      [
        'a blank name',
        new URLSearchParams({ user: '{"name":{"firstName":" "}}' }),
      ],
    ])('should leave the name empty with %s', (_case, form) => {
      expect(apple.identify(claims(), form).name).toBeNull();
    });

    it('should use the first name alone when there is no last name', () => {
      const form = new URLSearchParams({
        user: '{"name":{"firstName":"Ana"}}',
      });
      expect(apple.identify(claims(), form).name).toBe('Ana');
    });
  });

  describe('microsoft', () => {
    it('should accept only its tenant in single-tenant mode, with the subject tid:oid', () => {
      const microsoft = oidcProviderSettings('microsoft', config);

      expect(microsoft.issuer.href).toBe(
        `https://login.microsoftonline.com/${TENANT}/v2.0`,
      );
      expect(microsoft.authorizationParams).toEqual({
        scope: 'openid email profile',
      });
      expect(
        microsoft.identify(
          claims({
            tid: TENANT.toUpperCase(),
            oid: 'oid-1',
            email: 'Ana@Acme.com',
            name: 'Ana',
            email_verified: true,
          }),
          noForm,
        ),
      ).toEqual({
        provider: 'microsoft',
        subject: `${TENANT}:oid-1`,
        email: 'ana@acme.com',
        emailVerified: false,
        name: 'Ana',
        tenantId: TENANT,
        trustsEmail: false,
      });
      expect(
        reasonOf(() =>
          microsoft.identify(claims({ tid: OTHER_TENANT, oid: 'o' }), noForm),
        ),
      ).toBe('tenant_not_allowed');
    });

    it('should fall back to preferred_username when it looks like an e-mail', () => {
      const microsoft = oidcProviderSettings('microsoft', config);
      expect(
        microsoft.identify(
          claims({ tid: TENANT, oid: 'o', preferred_username: 'ana@acme.com' }),
          noForm,
        ).email,
      ).toBe('ana@acme.com');
      expect(
        microsoft.identify(
          claims({ tid: TENANT, oid: 'o', preferred_username: 'ana' }),
          noForm,
        ).email,
      ).toBeNull();
      expect(
        microsoft.identify(claims({ tid: TENANT, oid: 'o' }), noForm),
      ).toMatchObject({
        email: null,
        name: null,
      });
    });

    it('should refuse a token without tid or oid', () => {
      const microsoft = oidcProviderSettings('microsoft', config);
      expect(
        reasonOf(() => microsoft.identify(claims({ oid: 'o' }), noForm)),
      ).toBe('invalid_token');
      expect(
        reasonOf(() => microsoft.identify(claims({ tid: TENANT }), noForm)),
      ).toBe('invalid_token');
    });

    it('should accept only the allowed tenants in multi-tenant mode, never personal accounts', () => {
      const microsoft = oidcProviderSettings(
        'microsoft',
        configWith({
          ...env,
          OIDC_MICROSOFT_TENANT: 'organizations',
          OIDC_MICROSOFT_ALLOWED_TENANT_IDS: [TENANT],
        }),
      );
      expect(microsoft.issuer.href).toBe(
        'https://login.microsoftonline.com/organizations/v2.0',
      );
      expect(
        microsoft.identify(claims({ tid: TENANT, oid: 'o' }), noForm).tenantId,
      ).toBe(TENANT);
      expect(
        reasonOf(() =>
          microsoft.identify(claims({ tid: OTHER_TENANT, oid: 'o' }), noForm),
        ),
      ).toBe('tenant_not_allowed');
    });

    it('should accept any work tenant with *, but still no personal account', () => {
      const microsoft = oidcProviderSettings(
        'microsoft',
        configWith({
          ...env,
          OIDC_MICROSOFT_TENANT: 'common',
          OIDC_MICROSOFT_ALLOWED_TENANT_IDS: ['*'],
        }),
      );
      expect(
        microsoft.identify(claims({ tid: OTHER_TENANT, oid: 'o' }), noForm)
          .tenantId,
      ).toBe(OTHER_TENANT);
      expect(
        reasonOf(() =>
          microsoft.identify(
            claims({ tid: '9188040d-6c67-4c5b-b112-36a304b66dad', oid: 'o' }),
            noForm,
          ),
        ),
      ).toBe('tenant_not_allowed');
    });

    it('should refuse every tenant when the multi-tenant list is missing', () => {
      const microsoft = oidcProviderSettings(
        'microsoft',
        configWith({ ...env, OIDC_MICROSOFT_TENANT: 'organizations' }),
      );
      expect(
        reasonOf(() =>
          microsoft.identify(claims({ tid: TENANT, oid: 'o' }), noForm),
        ),
      ).toBe('tenant_not_allowed');
    });
  });
});
