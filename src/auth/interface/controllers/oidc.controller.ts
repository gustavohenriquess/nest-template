import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { CookieOptions, Request, Response } from 'express';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Public } from '@/core/auth/decorators/public.decorator';
import { authCookieOptions, setAuthCookies } from '@/core/auth/auth-cookies';
import { OidcLoginError, type OidcProviderKey } from '@/auth/domain/oidc';
import { OidcLoginUseCase } from '@/auth/application/use-cases/oidc-login.use-case';
import {
  SessionOpenerService,
  type LoginMetadata,
} from '@/auth/application/services/session-opener.service';
import { OidcClientService } from '@/auth/infrastructure/oidc/oidc-client.service';
import { OidcTransactionCodec } from '@/auth/infrastructure/oidc/oidc-transaction.codec';
import { isEnabledOidcProvider } from '@/auth/infrastructure/config/login-methods';
import { routeNotFound } from '@/auth/interface/route-not-found';

const TRANSACTION_COOKIE = 'oidc_tx';
const TRANSACTION_COOKIE_PATH = '/api/v1/auth/oidc';
const MAX_REDIRECT_PATH_LENGTH = 2048;
// '/painel?tab=1', never '//host' or '/\host': it stays on the front end
const RELATIVE_PATH = /^\/(?![/\\])[^\\\s]*$/;

// Only the string values of the query or form (no arrays or objects)
const toParams = (input: Record<string, unknown> = {}): URLSearchParams =>
  new URLSearchParams(
    Object.entries(input).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );

/**
 * Social login: authorize redirects to the provider, which sends the browser
 * back to callback. The session ends up in the same cookies as POST /login.
 */
@ApiTags('Auth')
@Controller({ path: 'auth/oidc', version: '1' })
export class OidcController {
  constructor(
    private readonly oidcClient: OidcClientService,
    private readonly transactionCodec: OidcTransactionCodec,
    private readonly oidcLoginUseCase: OidcLoginUseCase,
    private readonly sessionOpener: SessionOpenerService,
    private readonly configService: ConfigService,
    @InjectPinoLogger(OidcController.name)
    private readonly logger: PinoLogger,
  ) {}

  @Public()
  @Get(':provider/authorize')
  @ApiOperation({
    summary:
      'Start a social login (google, google-workspace, apple, microsoft)',
    description:
      'Redirects to the provider. redirect is a relative path appended to OIDC_SUCCESS_REDIRECT_URL after the login.',
  })
  @ApiResponse({ status: 302, description: 'To the provider' })
  @ApiResponse({ status: 404, description: 'Provider off or unknown' })
  async authorize(
    @Param('provider') provider: string,
    @Query('redirect') redirect: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const key = this.enabledProvider(provider, req);
    const redirectPath =
      typeof redirect === 'string' &&
      redirect.length <= MAX_REDIRECT_PATH_LENGTH &&
      RELATIVE_PATH.test(redirect)
        ? redirect
        : null;
    try {
      const { url, transaction } = await this.oidcClient.authorize(
        key,
        redirectPath,
      );
      res.cookie(TRANSACTION_COOKIE, this.transactionCodec.seal(transaction), {
        ...this.transactionCookieOptions(key),
        maxAge: this.transactionCodec.ttlMs,
      });
      res.redirect(302, url.href);
    } catch (error) {
      this.fail(res, error, key);
    }
  }

  @Public()
  @Get(':provider/callback')
  @ApiOperation({ summary: 'Provider callback (redirect)' })
  @ApiResponse({
    status: 302,
    description:
      'To OIDC_SUCCESS_REDIRECT_URL with the session cookies, or to OIDC_ERROR_REDIRECT_URL?error=<code>',
  })
  @ApiResponse({ status: 404, description: 'Provider off or unknown' })
  callback(
    @Param('provider') provider: string,
    @Query() query: Record<string, unknown>,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    return this.finish(provider, query, req, res);
  }

  @Public()
  @Post(':provider/callback')
  @ApiOperation({ summary: 'Provider callback (form_post, Apple only)' })
  @ApiResponse({
    status: 302,
    description:
      'To OIDC_SUCCESS_REDIRECT_URL with the session cookies, or to OIDC_ERROR_REDIRECT_URL?error=<code>',
  })
  @ApiResponse({
    status: 404,
    description: 'Provider off, unknown or not Apple',
  })
  async formPostCallback(
    @Param('provider') provider: string,
    @Body() body: Record<string, unknown>,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    if (provider !== 'apple') {
      throw routeNotFound(req);
    }
    await this.finish(provider, body, req, res);
  }

  private async finish(
    provider: string,
    input: Record<string, unknown>,
    req: Request,
    res: Response,
  ): Promise<void> {
    const key = this.enabledProvider(provider, req);
    const userAgent = req.headers['user-agent'];
    const metadata: LoginMetadata = {
      ipAddress: req.ip ?? null,
      userAgent: typeof userAgent === 'string' ? userAgent : null,
    };
    const cookie = (req.cookies as Record<string, unknown> | undefined)?.[
      TRANSACTION_COOKIE
    ];
    const transaction = this.transactionCodec.open(
      typeof cookie === 'string' ? cookie : undefined,
    );
    // Single use: a replayed callback finds no transaction
    res.clearCookie(TRANSACTION_COOKIE, this.transactionCookieOptions(key));
    try {
      const identity = await this.oidcClient.verify(
        key,
        toParams(input),
        transaction,
      );
      const tokens = await this.oidcLoginUseCase.execute(identity, metadata);
      setAuthCookies(
        res,
        tokens,
        authCookieOptions(this.configService.get<string>('NODE_ENV')),
      );
      const successUrl = this.configService.getOrThrow<string>(
        'OIDC_SUCCESS_REDIRECT_URL',
      );
      // verify() throws without a transaction of this provider
      const redirectPath = transaction!.redirectPath;
      res.redirect(
        302,
        redirectPath
          ? `${successUrl.replace(/\/+$/, '')}${redirectPath}`
          : successUrl,
      );
    } catch (error) {
      this.fail(res, error, key, metadata);
    }
  }

  private enabledProvider(provider: string, req: Request): OidcProviderKey {
    if (!isEnabledOidcProvider(this.configService, provider)) {
      throw routeNotFound(req);
    }
    return provider;
  }

  // Apple posts the callback from its own site: only a SameSite=None cookie
  // goes along, and browsers accept that one only when Secure
  private transactionCookieOptions(provider: OidcProviderKey): CookieOptions {
    const options: CookieOptions =
      provider === 'apple'
        ? { httpOnly: true, secure: true, sameSite: 'none' }
        : authCookieOptions(this.configService.get<string>('NODE_ENV'));
    return { ...options, path: TRANSACTION_COOKIE_PATH };
  }

  // The browser is in the middle of a redirect: it goes back to the front end
  // with the reason. Other errors (a database outage) stay a 500
  private fail(
    res: Response,
    error: unknown,
    provider: OidcProviderKey,
    metadata?: LoginMetadata,
  ): void {
    if (!(error instanceof OidcLoginError)) {
      throw error;
    }
    if (metadata) {
      this.sessionOpener.audit('FAILED', error.userId, null, metadata);
    }
    this.logger.warn(
      { provider, reason: error.reason, userId: error.userId },
      'Social login failed',
    );
    const url = new URL(
      this.configService.getOrThrow<string>('OIDC_ERROR_REDIRECT_URL'),
    );
    url.searchParams.set('error', error.reason);
    res.redirect(302, url.href);
  }
}
