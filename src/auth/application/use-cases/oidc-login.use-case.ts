import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  SessionOpenerService,
  type LoginMetadata,
  type LoginTokens,
} from '@/auth/application/services/session-opener.service';
import {
  EXTERNAL_IDENTITY_REPOSITORY,
  type ExternalIdentityRepository,
} from '@/auth/domain/repositories';
import {
  EMAIL_VOUCHING_PROVIDERS,
  OidcLoginError,
  type VerifiedExternalIdentity,
  vouchesForEmail,
} from '@/auth/domain/oidc';
import {
  USER_AUTH_READER,
  type UserAuthReader,
} from '@/users/application/ports/user-auth-reader.port';
import {
  USER_PROVISIONER,
  type UserProvisioner,
} from '@/users/application/ports/user-provisioner.port';
import type { User } from '@/users/domain/entities/user.entity';
import { ConflictError } from '@/core/errors/domain.error';

/**
 * Logs in with an identity an OIDC provider vouched for: the user of the
 * identity, else the user with its verified e-mail (linked now), else a new
 * user without password, roles or permissions. Throws OidcLoginError.
 */
@Injectable()
export class OidcLoginUseCase {
  constructor(
    @Inject(EXTERNAL_IDENTITY_REPOSITORY)
    private readonly identities: ExternalIdentityRepository,
    @Inject(USER_AUTH_READER)
    private readonly userReader: UserAuthReader,
    @Inject(USER_PROVISIONER)
    private readonly provisioner: UserProvisioner,
    private readonly sessionOpener: SessionOpenerService,
    private readonly configService: ConfigService,
  ) {}

  async execute(
    identity: VerifiedExternalIdentity,
    metadata?: LoginMetadata,
  ): Promise<LoginTokens> {
    const user = await this.resolveUser(identity);
    const userId = user.id.toString();
    // Same rule as the password login: a social login never revives an
    // inactive, pending or deleted account
    if (!user.isActive) {
      throw new OidcLoginError('inactive_user', userId);
    }
    const tokens = await this.sessionOpener.open(user, metadata);
    if (!tokens) {
      throw new OidcLoginError('inactive_user', userId);
    }
    return tokens;
  }

  private async resolveUser(identity: VerifiedExternalIdentity): Promise<User> {
    const known = await this.findByIdentity(identity);
    if (known) return known;

    const { email } = identity;
    // A provider that asserts email_verified must assert it, even when the
    // e-mail is not trusted for linking (a Google address outside Gmail)
    if (
      !email ||
      (EMAIL_VOUCHING_PROVIDERS.includes(identity.provider) &&
        !identity.emailVerified)
    ) {
      throw new OidcLoginError('email_not_verified');
    }
    const data = {
      provider: identity.provider,
      subject: identity.subject,
      email,
      tenantId: identity.tenantId,
    };
    try {
      if (
        identity.trustsEmail &&
        this.configService.get<boolean>('OIDC_LINK_BY_EMAIL') === true
      ) {
        const existing = await this.userReader.findForLogin(email);
        if (existing) {
          await this.assertEmailProven(existing);
          await this.identities.link(existing.id.toString(), data);
          return existing;
        }
      }
      return await this.provisioner.createWithExternalIdentity({
        name: identity.name ?? email.split('@')[0],
        email,
        // D-13: only an e-mail the provider proves counts as verified (not
        // Entra ID, nor a Google address outside Gmail)
        emailVerified:
          identity.emailVerified && vouchesForEmail(identity.provider, email),
        identity: data,
      });
    } catch (error) {
      if (!(error instanceof ConflictError)) throw error;
      // A concurrent first login of this identity won the insert; otherwise
      // the e-mail (or this provider) is taken by an account it may not join
      const winner = await this.findByIdentity(identity);
      if (winner) return winner;
      throw new OidcLoginError('account_not_found');
    }
  }

  // Pre-account takeover: an account created by Entra ID, or by a Google
  // address outside Gmail, never proved its e-mail and must not receive the
  // verified login of the real owner. Not joinable: no password and only
  // identities that do not vouch for the e-mail (vouchesForEmail). One made
  // another way (an admin, a seed) has no identity and stays joinable
  private async assertEmailProven(user: User): Promise<void> {
    if (user.password) return;
    const identities = await this.identities.findByUser(user.id.toString());
    if (
      identities.length > 0 &&
      !identities.some((i) => vouchesForEmail(i.provider, i.email))
    ) {
      throw new ConflictError('The account never proved its e-mail');
    }
  }

  private async findByIdentity(
    identity: VerifiedExternalIdentity,
  ): Promise<User | null> {
    const userId = await this.identities.findUserId(
      identity.provider,
      identity.subject,
    );
    return userId ? this.userReader.findForRefresh(userId) : null;
  }
}
