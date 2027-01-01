import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto';
import type { MockInstance } from 'vitest';
import request from 'supertest';
import * as jwt from 'jsonwebtoken';
import * as argon2 from 'argon2';
import { generateOpaqueToken } from '@/core/utils/opaque-token.helper';
import { type INestApplication } from '@nestjs/common';
import { E2EHelper } from './utils/e2e-helper';
import { waitFor } from './utils/wait-for';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { CustomThrottlerGuard } from '@/core/guards/custom-throttler.guard';

// ConfigModule reads process.env when AppModule is imported, hence hoisted.
// Every provider is on; their endpoints are served by the fake below, so the
// suite never leaves the machine. Each used state is recorded in Postgres, so
// the suite runs without Redis here and with it in oidc-login-redis.e2e-spec
const keys = vi.hoisted(() => {
  const crypto = process.getBuiltinModule('node:crypto');
  const apple = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  Object.assign(process.env, {
    CACHE_ENABLED: process.env.OIDC_E2E_CACHE_ENABLED ?? 'false',
    OIDC_GOOGLE_ENABLED: 'true',
    OIDC_GOOGLE_WORKSPACE_ENABLED: 'true',
    OIDC_APPLE_ENABLED: 'true',
    OIDC_MICROSOFT_ENABLED: 'true',
    OIDC_CALLBACK_BASE_URL: 'https://api.example.test',
    OIDC_SUCCESS_REDIRECT_URL: 'https://app.example.test/welcome',
    OIDC_ERROR_REDIRECT_URL: 'https://app.example.test/login',
    OIDC_GOOGLE_CLIENT_ID: 'google-client',
    OIDC_GOOGLE_CLIENT_SECRET: 'google-secret',
    OIDC_GOOGLE_WORKSPACE_CLIENT_ID: 'workspace-client',
    OIDC_GOOGLE_WORKSPACE_CLIENT_SECRET: 'workspace-secret',
    OIDC_GOOGLE_WORKSPACE_ALLOWED_DOMAINS: 'acme.com',
    OIDC_APPLE_CLIENT_ID: 'com.acme.web',
    OIDC_APPLE_TEAM_ID: 'TEAM123',
    OIDC_APPLE_KEY_ID: 'APPLEKEY',
    OIDC_APPLE_PRIVATE_KEY: apple.privateKey
      .export({ type: 'pkcs8', format: 'pem' })
      .toString()
      .replace(/\n/g, '\\n'),
    OIDC_MICROSOFT_CLIENT_ID: 'microsoft-client',
    OIDC_MICROSOFT_CLIENT_SECRET: 'microsoft-secret',
    OIDC_MICROSOFT_TENANT: 'organizations',
    OIDC_MICROSOFT_ALLOWED_TENANT_IDS: '11111111-1111-1111-1111-111111111111',
  });
  return { applePublicKey: apple.publicKey };
});

const ALLOWED_TENANT = '11111111-1111-1111-1111-111111111111';
const OTHER_TENANT = '22222222-2222-2222-2222-222222222222';
const SUCCESS = 'https://app.example.test/welcome';
const ERROR = 'https://app.example.test/login';
const EMAIL_DOMAIN = '@oidc-e2e.test';
// Google trusts only a Gmail address for linking by e-mail
const gmail = (local: string) => `oidc-e2e.${local}@gmail.com`;

// The provider side: discovery, JWKS and token endpoints of the four issuers
const signingKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = {
  ...signingKey.publicKey.export({ format: 'jwk' }),
  kid: 'k1',
  alg: 'RS256',
  use: 'sig',
};
const issuers = {
  google: {
    issuer: 'https://accounts.google.com',
    base: 'https://accounts.google.com',
  },
  apple: {
    issuer: 'https://appleid.apple.com',
    base: 'https://appleid.apple.com',
  },
  microsoft: {
    issuer: 'https://login.microsoftonline.com/{tenantid}/v2.0',
    base: 'https://login.microsoftonline.com/organizations/v2.0',
  },
};
const metadata = (base: string, issuer: string) => ({
  issuer,
  authorization_endpoint: `${base}/authorize`,
  token_endpoint: `${base}/token`,
  jwks_uri: `${base}/keys`,
  response_types_supported: ['code'],
  subject_types_supported: ['public'],
  id_token_signing_alg_values_supported: ['RS256'],
});

interface PendingCode {
  claims: Record<string, unknown>;
  codeChallenge: string;
  clientId: string;
}
const codes = new Map<string, PendingCode>();
const tokenRequests: URLSearchParams[] = [];

function fakeProvider(url: URL, init?: RequestInit): Response | null {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  for (const { issuer, base } of Object.values(issuers)) {
    if (url.href === `${base}/.well-known/openid-configuration`) {
      return json(metadata(base, issuer));
    }
    if (url.href === `${base}/keys`) return json({ keys: [jwk] });
    if (url.href === `${base}/token`) {
      const body = new URLSearchParams(init?.body as string);
      tokenRequests.push(body);
      const pending = codes.get(body.get('code') ?? '');
      codes.delete(body.get('code') ?? '');
      const challenge = createHash('sha256')
        .update(body.get('code_verifier') ?? '')
        .digest('base64url');
      if (!pending || challenge !== pending.codeChallenge) {
        return json({ error: 'invalid_grant' }, 400);
      }
      const idToken = jwt.sign(
        { aud: pending.clientId, ...pending.claims },
        signingKey.privateKey,
        { algorithm: 'RS256', keyid: 'k1', expiresIn: 300 },
      );
      return json({
        access_token: 'at',
        token_type: 'Bearer',
        expires_in: 300,
        id_token: idToken,
      });
    }
  }
  return null;
}

const cookiesOf = (res: request.Response): string[] =>
  (res.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
// The value of the cookie set, skipping the ones only cleared (empty)
const cookieValue = (res: request.Response, name: string) =>
  cookiesOf(res)
    .filter((c) => c.startsWith(`${name}=`))
    .map((c) => c.slice(name.length + 1, c.indexOf(';')))
    .find(Boolean);

describe('Social login via OIDC (e2e)', () => {
  const helper = new E2EHelper();
  let app: INestApplication;
  let prisma: PrismaService;
  let throttleSpy: MockInstance;
  const http = () => request(app.getHttpServer() as never);

  beforeAll(async () => {
    const realFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(
          input instanceof Request ? input.url : input.toString(),
        );
        return Promise.resolve(
          fakeProvider(url, init) ?? realFetch(input, init),
        );
      },
    );
    app = await helper.bootstrap();
    prisma = app.get(PrismaService);
    throttleSpy = vi
      .spyOn(CustomThrottlerGuard.prototype, 'canActivate')
      .mockResolvedValue(true);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: {
        OR: [
          { email: { endsWith: EMAIL_DOMAIN } },
          { email: { startsWith: 'oidc-e2e.', endsWith: '@gmail.com' } },
        ],
      },
    });
    throttleSpy.mockRestore();
    vi.unstubAllGlobals();
    await helper.teardown();
  });

  // GET authorize, then the provider "issues" a code for these claims
  async function authorize(provider: string, path = '') {
    const res = await http()
      .get(`/api/v1/auth/oidc/${provider}/authorize${path}`)
      .expect(302);
    const location = new URL(res.headers.location);
    return {
      location,
      cookie: `oidc_tx=${cookieValue(res, 'oidc_tx')}`,
      setCookie: cookiesOf(res).find((c) => c.startsWith('oidc_tx=')) ?? '',
      state: location.searchParams.get('state') ?? '',
      nonce: location.searchParams.get('nonce') ?? '',
      issue(claims: Record<string, unknown>) {
        const code = randomUUID();
        codes.set(code, {
          claims: { nonce: location.searchParams.get('nonce'), ...claims },
          codeChallenge: location.searchParams.get('code_challenge') ?? '',
          clientId: location.searchParams.get('client_id') ?? '',
        });
        return code;
      },
    };
  }

  async function googleLogin(claims: Record<string, unknown>, path = '') {
    const flow = await authorize('google', path);
    const code = flow.issue({ iss: 'https://accounts.google.com', ...claims });
    return http()
      .get('/api/v1/auth/oidc/google/callback')
      .query({ code, state: flow.state })
      .set('Cookie', flow.cookie)
      .expect(302);
  }

  // The audit is written by an @OnEvent listener after the response: poll
  // until it lands (null keeps waitFor polling; a throw would end it at once)
  const auditWritten = (userId: string, status: 'SUCCESS' | 'FAILED') =>
    waitFor(async () =>
      (await prisma.loginAudit.count({ where: { userId, status } })) === 1
        ? true
        : null,
    );

  const errorOf = (res: request.Response) =>
    new URL(res.headers.location).searchParams.get('error');

  it('should list every enabled login method', async () => {
    const res = await http().get('/api/v1/auth/providers').expect(200);
    expect((res.body as { data: unknown }).data).toEqual({
      providers: [
        'password',
        'google',
        'google-workspace',
        'apple',
        'microsoft',
      ],
    });
  });

  it('should redirect to the provider with PKCE (S256), state and nonce, and seal them in oidc_tx', async () => {
    const flow = await authorize('google', '?redirect=/painel');

    expect(flow.location.origin + flow.location.pathname).toBe(
      'https://accounts.google.com/authorize',
    );
    expect(Object.fromEntries(flow.location.searchParams)).toMatchObject({
      response_type: 'code',
      client_id: 'google-client',
      scope: 'openid email profile',
      code_challenge_method: 'S256',
      redirect_uri: 'https://api.example.test/api/v1/auth/oidc/google/callback',
    });
    expect(flow.state.length).toBeGreaterThanOrEqual(43);
    expect(flow.nonce.length).toBeGreaterThanOrEqual(43);
    expect(flow.setCookie).toMatch(/HttpOnly/);
    expect(flow.setCookie).toMatch(/Path=\/api\/v1\/auth\/oidc/);
    expect(flow.setCookie).toMatch(/SameSite=Lax/);
  });

  it('should create an active user without password or roles on the first Google login, and reuse it after', async () => {
    const claims = {
      sub: 'google-new',
      email: `New.User${EMAIL_DOMAIN}`,
      email_verified: true,
      name: 'New User',
    };
    const res = await googleLogin(claims, '?redirect=/painel?tab=1');

    expect(res.headers.location).toBe(`${SUCCESS}/painel?tab=1`);
    const accessToken = cookieValue(res, 'accessToken');
    expect(accessToken).toBeTruthy();
    expect(cookieValue(res, 'refreshToken')).toBeTruthy();
    expect(cookiesOf(res).find((c) => c.startsWith('oidc_tx='))).toMatch(
      /Expires=Thu, 01 Jan 1970/,
    );

    const user = await prisma.user.findUniqueOrThrow({
      where: { email: `new.user${EMAIL_DOMAIN}` },
      include: { roles: true, permissions: true, externalIdentities: true },
    });
    expect(user).toMatchObject({
      name: 'New User',
      status: 'ACTIVE',
      password: null,
      roles: [],
      permissions: [],
      // D-13: a Google address outside Gmail is not proved
      emailVerifiedAt: null,
    });
    expect(user.externalIdentities).toEqual([
      expect.objectContaining({
        provider: 'google',
        subject: 'google-new',
        email: `new.user${EMAIL_DOMAIN}`,
      }),
    ]);

    // D-02: only-authenticated routes work, role-protected ones answer 403
    await http()
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    await http()
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(403);
    // The session refreshes like a password one
    await http()
      .post('/api/v1/auth/refresh')
      .set('Cookie', `refreshToken=${cookieValue(res, 'refreshToken')}`)
      .expect(200);
    await auditWritten(user.id, 'SUCCESS');

    // Same identity, other e-mail now: the identity wins, nothing is created
    await googleLogin({ ...claims, email: `changed${EMAIL_DOMAIN}` });
    expect(
      await prisma.user.count({
        where: {
          email: { in: [`new.user${EMAIL_DOMAIN}`, `changed${EMAIL_DOMAIN}`] },
        },
      }),
    ).toBe(1);
  });

  // D-13, and the password login of an account a social login created
  it('should verify a proved Gmail address, refuse the password login and ignore the lockout', async () => {
    const email = gmail('social');
    expect(
      (await googleLogin({ sub: 'google-social', email, email_verified: true }))
        .headers.location,
    ).toBe(SUCCESS);
    const created = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(created.emailVerifiedAt).toBeInstanceOf(Date);

    // No password: the 401 of a wrong password, counted toward the lockout
    await http()
      .post('/api/v1/auth/login')
      .send({ email, password: 'Whatever123!' })
      .expect(401);
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { email } }))
        .failedLoginCount,
    ).toBe(1);

    // The social login neither reads nor clears the password lockout
    await prisma.user.update({
      where: { email },
      data: { lockedUntil: new Date(Date.now() + 60_000) },
    });
    expect(
      (await googleLogin({ sub: 'google-social', email, email_verified: true }))
        .headers.location,
    ).toBe(SUCCESS);
    expect(
      await prisma.user.findUniqueOrThrow({ where: { email } }),
    ).toMatchObject({
      failedLoginCount: 1,
      lockedUntil: expect.any(Date) as Date,
    });
  });

  it('should link the first Google login to the user with the same verified Gmail address', async () => {
    const existing = await prisma.user.create({
      data: {
        name: 'Has Password',
        email: gmail('linked'),
        password: 'hash',
        status: 'ACTIVE',
      },
    });

    const res = await googleLogin({
      sub: 'google-linked',
      email: gmail('linked'),
      email_verified: 'true',
    });

    expect(res.headers.location).toBe(SUCCESS);
    const identity = await prisma.externalIdentity.findUniqueOrThrow({
      where: {
        provider_subject: { provider: 'google', subject: 'google-linked' },
      },
    });
    expect(identity.userId).toBe(existing.id);
  });

  // A consumer Google account can carry a company address it no longer owns;
  // company accounts come in through Workspace, checked by hd
  it('should not link a Google login outside Gmail by e-mail, even verified', async () => {
    await prisma.user.create({
      data: {
        name: 'Company User',
        email: `company${EMAIL_DOMAIN}`,
        password: 'hash',
        status: 'ACTIVE',
      },
    });

    const res = await googleLogin({
      sub: 'google-company',
      email: `company${EMAIL_DOMAIN}`,
      email_verified: true,
    });

    expect(errorOf(res)).toBe('account_not_found');
    expect(
      await prisma.externalIdentity.count({
        where: { provider: 'google', subject: 'google-company' },
      }),
    ).toBe(0);
  });

  it('should refuse an unverified e-mail without creating or linking anything', async () => {
    const res = await googleLogin({
      sub: 'google-unverified',
      email: `unverified${EMAIL_DOMAIN}`,
      email_verified: false,
    });

    expect(res.headers.location).toBe(`${ERROR}?error=email_not_verified`);
    expect(
      await prisma.user.count({
        where: { email: `unverified${EMAIL_DOMAIN}` },
      }),
    ).toBe(0);
  });

  it('should refuse an inactive user and audit the failure', async () => {
    const inactive = await prisma.user.create({
      data: {
        name: 'Inactive',
        email: gmail('inactive'),
        status: 'INACTIVE',
      },
    });

    const res = await googleLogin({
      sub: 'google-inactive',
      email: gmail('inactive'),
      email_verified: true,
    });

    expect(errorOf(res)).toBe('inactive_user');
    expect(cookieValue(res, 'accessToken')).toBeUndefined();
    await auditWritten(inactive.id, 'FAILED');
  });

  it('should refuse a callback without the transaction cookie, of another flow, or replayed', async () => {
    const flow = await authorize('google');
    const claims = {
      iss: 'https://accounts.google.com',
      sub: 'x',
      email: `x${EMAIL_DOMAIN}`,
      email_verified: true,
    };
    const code = flow.issue(claims);

    const noCookie = await http()
      .get('/api/v1/auth/oidc/google/callback')
      .query({ code, state: flow.state })
      .expect(302);
    expect(errorOf(noCookie)).toBe('invalid_state');

    const other = await authorize('google');
    const swapped = await http()
      .get('/api/v1/auth/oidc/google/callback')
      .query({ code, state: flow.state })
      .set('Cookie', other.cookie)
      .expect(302);
    expect(errorOf(swapped)).toBe('invalid_state');

    const tampered = await http()
      .get('/api/v1/auth/oidc/google/callback')
      .query({ code, state: flow.state })
      .set('Cookie', `${flow.cookie}x`)
      .expect(302);
    expect(errorOf(tampered)).toBe('invalid_state');

    // The cookie of another provider does not open this one
    const apple = await authorize('apple');
    const crossProvider = await http()
      .get('/api/v1/auth/oidc/google/callback')
      .query({ code, state: apple.state })
      .set('Cookie', apple.cookie)
      .expect(302);
    expect(errorOf(crossProvider)).toBe('invalid_state');

    const first = await http()
      .get('/api/v1/auth/oidc/google/callback')
      .query({ code, state: flow.state })
      .set('Cookie', flow.cookie)
      .expect(302);
    expect(first.headers.location).toBe(SUCCESS);
    // The state is used once: replaying the cookie fails before the code is
    // exchanged, even with a fresh code the provider would accept
    const tokenCalls = tokenRequests.length;
    const replay = await http()
      .get('/api/v1/auth/oidc/google/callback')
      .query({ code: flow.issue(claims), state: flow.state })
      .set('Cookie', flow.cookie)
      .expect(302);
    expect(errorOf(replay)).toBe('invalid_state');
    expect(tokenRequests).toHaveLength(tokenCalls);
  });

  it('should refuse an ID token with another nonce, issuer or audience', async () => {
    for (const claims of [
      { nonce: 'other-nonce' },
      { iss: 'https://evil.example.test' },
      { aud: 'other-client' },
    ]) {
      const res = await googleLogin({
        sub: 'google-bad',
        email: `bad${EMAIL_DOMAIN}`,
        email_verified: true,
        ...claims,
      });
      expect(errorOf(res)).toBe('invalid_token');
    }
    expect(
      await prisma.user.count({ where: { email: `bad${EMAIL_DOMAIN}` } }),
    ).toBe(0);
  });

  it('should send the user back with access_denied when they cancel at the provider', async () => {
    const flow = await authorize('google');
    const res = await http()
      .get('/api/v1/auth/oidc/google/callback')
      .query({ error: 'access_denied', state: flow.state })
      .set('Cookie', flow.cookie)
      .expect(302);
    expect(errorOf(res)).toBe('access_denied');
  });

  it('should ignore a redirect that leaves the front end', async () => {
    for (const redirect of [
      '//evil.test',
      'https://evil.test',
      '/\\evil.test',
    ]) {
      const flow = await authorize(
        'google',
        `?redirect=${encodeURIComponent(redirect)}`,
      );
      const code = flow.issue({
        iss: 'https://accounts.google.com',
        sub: 'google-redirect',
        email: `redirect${EMAIL_DOMAIN}`,
        email_verified: true,
      });
      const res = await http()
        .get('/api/v1/auth/oidc/google/callback')
        .query({ code, state: flow.state })
        .set('Cookie', flow.cookie)
        .expect(302);
      expect(res.headers.location).toBe(SUCCESS);
    }
  });

  it('should ignore a percent-encoded redirect that leaves the front end', async () => {
    // Raw on the wire: Express decodes them to //evil.test and /\\evil.test
    for (const redirect of ['%2F%2Fevil.test', '/%5Cevil.test']) {
      const flow = await authorize('google', `?redirect=${redirect}`);
      const code = flow.issue({
        iss: 'https://accounts.google.com',
        sub: 'google-redirect',
        email: `redirect${EMAIL_DOMAIN}`,
        email_verified: true,
      });
      const res = await http()
        .get('/api/v1/auth/oidc/google/callback')
        .query({ code, state: flow.state })
        .set('Cookie', flow.cookie)
        .expect(302);
      expect(res.headers.location).toBe(SUCCESS);
    }
  });

  it('should answer 404 for an unknown provider and for a form_post callback outside Apple', async () => {
    await http().get('/api/v1/auth/oidc/github/authorize').expect(404);
    await http().post('/api/v1/auth/oidc/google/callback').expect(404);
  });

  describe('Google Workspace', () => {
    it('should send hd as a hint and accept only an allowed hd claim', async () => {
      const flow = await authorize('google-workspace');
      expect(flow.location.searchParams.get('hd')).toBe('acme.com');

      const login = async (claims: Record<string, unknown>) => {
        const current = await authorize('google-workspace');
        const code = current.issue({
          iss: 'https://accounts.google.com',
          email_verified: true,
          ...claims,
        });
        return http()
          .get('/api/v1/auth/oidc/google-workspace/callback')
          .query({ code, state: current.state })
          .set('Cookie', current.cookie)
          .expect(302);
      };

      // An e-mail at an allowed domain is not enough without the hd claim
      expect(
        errorOf(await login({ sub: 'ws-1', email: `ws${EMAIL_DOMAIN}` })),
      ).toBe('domain_not_allowed');
      expect(
        errorOf(
          await login({
            sub: 'ws-2',
            email: `ws${EMAIL_DOMAIN}`,
            hd: 'other.com',
          }),
        ),
      ).toBe('domain_not_allowed');
      const ok = await login({
        sub: 'ws-3',
        email: `ws${EMAIL_DOMAIN}`,
        hd: 'ACME.com',
      });
      expect(ok.headers.location).toBe(SUCCESS);
      const identity = await prisma.externalIdentity.findUniqueOrThrow({
        where: {
          provider_subject: { provider: 'google-workspace', subject: 'ws-3' },
        },
      });
      expect(identity.tenantId).toBe('acme.com');
    });
  });

  describe('Apple', () => {
    it('should use form_post, sign the client secret with ES256 and take the name from the first post', async () => {
      const flow = await authorize('apple');
      expect(flow.location.searchParams.get('response_mode')).toBe('form_post');
      expect(flow.location.searchParams.get('scope')).toBe('openid email name');
      expect(flow.setCookie).toMatch(/SameSite=None/);
      expect(flow.setCookie).toMatch(/Secure/);

      const code = flow.issue({
        iss: 'https://appleid.apple.com',
        sub: 'apple-1',
        email: `apple${EMAIL_DOMAIN}`,
        email_verified: 'true',
      });
      const res = await http()
        .post('/api/v1/auth/oidc/apple/callback')
        .type('form')
        .set('Cookie', flow.cookie)
        .send({
          code,
          state: flow.state,
          user: JSON.stringify({
            name: { firstName: 'Maçã', lastName: 'Silva' },
            email: `spoofed${EMAIL_DOMAIN}`,
          }),
        })
        .expect(302);

      expect(res.headers.location).toBe(SUCCESS);
      const user = await prisma.user.findUniqueOrThrow({
        where: { email: `apple${EMAIL_DOMAIN}` },
      });
      expect(user.name).toBe('Maçã Silva');

      const clientSecret = tokenRequests.at(-1)?.get('client_secret') ?? '';
      const verified = jwt.verify(clientSecret, keys.applePublicKey, {
        algorithms: ['ES256'],
      }) as jwt.JwtPayload;
      expect(verified).toMatchObject({
        iss: 'TEAM123',
        sub: 'com.acme.web',
        aud: 'https://appleid.apple.com',
      });
      expect(jwt.decode(clientSecret, { complete: true })?.header.kid).toBe(
        'APPLEKEY',
      );
    });
  });

  describe('Microsoft Entra ID (multi-tenant)', () => {
    const login = async (claims: Record<string, unknown>) => {
      const flow = await authorize('microsoft');
      const tid = (claims.tid as string | undefined) ?? ALLOWED_TENANT;
      const code = flow.issue({
        iss: `https://login.microsoftonline.com/${tid}/v2.0`,
        tid,
        ...claims,
      });
      return http()
        .get('/api/v1/auth/oidc/microsoft/callback')
        .query({ code, state: flow.state })
        .set('Cookie', flow.cookie)
        .expect(302);
    };

    it('should create the user of an allowed tenant with the subject tid:oid', async () => {
      const res = await login({
        sub: 'ms-sub',
        oid: 'ms-oid-1',
        email: `entra${EMAIL_DOMAIN}`,
        name: 'Entra User',
      });

      expect(res.headers.location).toBe(SUCCESS);
      const identity = await prisma.externalIdentity.findUniqueOrThrow({
        where: {
          provider_subject: {
            provider: 'microsoft',
            subject: `${ALLOWED_TENANT}:ms-oid-1`,
          },
        },
        include: { user: true },
      });
      expect(identity.tenantId).toBe(ALLOWED_TENANT);
      // D-13: Entra ID does not prove the e-mail
      expect(identity.user.emailVerifiedAt).toBeNull();
    });

    it('should refuse a tenant off the list, personal accounts and an iss of another tenant', async () => {
      expect(
        errorOf(
          await login({
            sub: 's',
            oid: 'o',
            email: `t${EMAIL_DOMAIN}`,
            tid: OTHER_TENANT,
          }),
        ),
      ).toBe('tenant_not_allowed');
      expect(
        errorOf(
          await login({
            sub: 's',
            oid: 'o',
            email: `t${EMAIL_DOMAIN}`,
            tid: '9188040d-6c67-4c5b-b112-36a304b66dad',
          }),
        ),
      ).toBe('tenant_not_allowed');
      expect(
        errorOf(
          await login({
            sub: 's',
            oid: 'o',
            email: `t${EMAIL_DOMAIN}`,
            iss: `https://login.microsoftonline.com/${OTHER_TENANT}/v2.0`,
          }),
        ),
      ).toBe('invalid_token');
    });

    it('should never link by e-mail, even to an existing account', async () => {
      await prisma.user.create({
        data: {
          name: 'Victim',
          email: `victim${EMAIL_DOMAIN}`,
          password: 'hash',
          status: 'ACTIVE',
        },
      });

      const res = await login({
        sub: 's',
        oid: 'attacker',
        email: `victim${EMAIL_DOMAIN}`,
      });

      expect(errorOf(res)).toBe('account_not_found');
      expect(
        await prisma.externalIdentity.count({
          where: {
            provider: 'microsoft',
            subject: `${ALLOWED_TENANT}:attacker`,
          },
        }),
      ).toBe(0);
    });

    // Pre-account hijacking: the attacker signs up through Entra with the
    // victim's e-mail, which Entra does not prove. The victim's later Google
    // login, with that e-mail verified, must not land in that account
    it('should not link a verified login to an account created by Entra alone', async () => {
      const email = gmail('victim2');
      expect(
        (await login({ sub: 's', oid: 'attacker-2', email })).headers.location,
      ).toBe(SUCCESS);
      const planted = await prisma.user.findUniqueOrThrow({ where: { email } });

      const res = await googleLogin({
        sub: 'google-victim',
        email,
        email_verified: true,
      });

      expect(errorOf(res)).toBe('account_not_found');
      expect(cookieValue(res, 'accessToken')).toBeUndefined();
      expect(
        await prisma.externalIdentity.findMany({
          where: { userId: planted.id },
          select: { provider: true },
        }),
      ).toEqual([{ provider: 'microsoft' }]);
    });

    // The admin hands the account to its real owner by setting a password:
    // the Entra identity, maybe the attacker's, goes with its sessions
    it('should unlink the Entra identity and end its sessions when an admin sets the password', async () => {
      const email = gmail('victim3');
      const attacker = await login({ sub: 's', oid: 'attacker-3', email });
      expect(attacker.headers.location).toBe(SUCCESS);
      const planted = await prisma.user.findUniqueOrThrow({ where: { email } });
      await prisma.user.create({
        data: {
          name: 'Admin',
          email: `admin${EMAIL_DOMAIN}`,
          password: await argon2.hash('Admin123!'),
          status: 'ACTIVE',
          roles: {
            connectOrCreate: {
              where: { name: 'ADMIN' },
              create: { name: 'ADMIN' },
            },
          },
        },
      });
      const admin = await http()
        .post('/api/v1/auth/login')
        .send({ email: `admin${EMAIL_DOMAIN}`, password: 'Admin123!' })
        .expect(200);

      await http()
        .patch(`/api/v1/users/${planted.id}`)
        .set(
          'Authorization',
          `Bearer ${(admin.body as { data: { accessToken: string } }).data.accessToken}`,
        )
        .send({ password: 'Owner123!' })
        .expect(200);

      expect(
        await prisma.externalIdentity.count({ where: { userId: planted.id } }),
      ).toBe(0);
      await http()
        .get('/api/v1/auth/sessions')
        .set('Authorization', `Bearer ${cookieValue(attacker, 'accessToken')}`)
        .expect(401);
      await http()
        .post('/api/v1/auth/refresh')
        .set('Cookie', `refreshToken=${cookieValue(attacker, 'refreshToken')}`)
        .expect(401);
      // The Entra login no longer opens that account
      expect(errorOf(await login({ sub: 's', oid: 'attacker-3', email }))).toBe(
        'account_not_found',
      );
      // The owner's verified Gmail login now joins it
      const owner = await googleLogin({
        sub: 'google-owner-3',
        email,
        email_verified: true,
      });
      expect(owner.headers.location).toBe(SUCCESS);
      expect(
        await prisma.externalIdentity.findMany({
          where: { userId: planted.id },
          select: { provider: true },
        }),
      ).toEqual([{ provider: 'google' }]);
    });

    // The owner gets the reset e-mail and sets a password: the same rule as
    // an admin setting it
    it('should unlink the Entra identity and end its sessions when the owner resets the password', async () => {
      const email = gmail('victim4');
      const attacker = await login({ sub: 's', oid: 'attacker-4', email });
      expect(attacker.headers.location).toBe(SUCCESS);
      const planted = await prisma.user.findUniqueOrThrow({ where: { email } });
      const { rawToken, tokenHash } = generateOpaqueToken();
      await prisma.accountToken.create({
        data: {
          userId: planted.id,
          type: 'PASSWORD_RESET',
          tokenHash,
          expiresAt: new Date(Date.now() + 60_000),
        },
      });

      await http()
        .post('/api/v1/auth/reset-password')
        .send({ token: rawToken, password: 'Owner123!Strong' })
        .expect(204);

      expect(
        await prisma.externalIdentity.count({ where: { userId: planted.id } }),
      ).toBe(0);
      await http()
        .post('/api/v1/auth/refresh')
        .set('Cookie', `refreshToken=${cookieValue(attacker, 'refreshToken')}`)
        .expect(401);
      expect(errorOf(await login({ sub: 's', oid: 'attacker-4', email }))).toBe(
        'account_not_found',
      );
      await http()
        .post('/api/v1/auth/login')
        .send({ email, password: 'Owner123!Strong' })
        .expect(200);
    });
  });
});
