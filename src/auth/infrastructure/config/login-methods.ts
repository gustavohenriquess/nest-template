import type { ConfigService } from '@nestjs/config';
import {
  LOGIN_METHODS,
  type LoginMethod,
  type OidcProviderKey,
} from '@/auth/domain/oidc';

const LOGIN_METHOD_FLAGS: Record<LoginMethod, string> = {
  password: 'AUTH_PASSWORD_LOGIN_ENABLED',
  google: 'OIDC_GOOGLE_ENABLED',
  'google-workspace': 'OIDC_GOOGLE_WORKSPACE_ENABLED',
  apple: 'OIDC_APPLE_ENABLED',
  microsoft: 'OIDC_MICROSOFT_ENABLED',
};

/** The login methods whose feature flag is on (validated by env.schema). */
export function enabledLoginMethods(config: ConfigService): LoginMethod[] {
  return LOGIN_METHODS.filter(
    (method) => config.get<boolean>(LOGIN_METHOD_FLAGS[method]) === true,
  );
}

export function isEnabledOidcProvider(
  config: ConfigService,
  provider: string,
): provider is OidcProviderKey {
  return (
    provider !== 'password' &&
    enabledLoginMethods(config).includes(provider as LoginMethod)
  );
}
