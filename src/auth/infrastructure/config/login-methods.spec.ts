import type { ConfigService } from '@nestjs/config';
import { enabledLoginMethods, isEnabledOidcProvider } from './login-methods';

const configWith = (flags: Record<string, boolean>) =>
  ({ get: (key: string) => flags[key] }) as unknown as ConfigService;

describe('login methods', () => {
  const config = configWith({
    AUTH_PASSWORD_LOGIN_ENABLED: true,
    OIDC_GOOGLE_ENABLED: false,
    OIDC_APPLE_ENABLED: true,
    OIDC_MICROSOFT_ENABLED: true,
  });

  it('should list only the enabled methods, in a fixed order', () => {
    expect(enabledLoginMethods(config)).toEqual([
      'password',
      'apple',
      'microsoft',
    ]);
  });

  it('should tell an enabled social login apart from the rest', () => {
    expect(isEnabledOidcProvider(config, 'apple')).toBe(true);
    expect(isEnabledOidcProvider(config, 'google')).toBe(false);
    expect(isEnabledOidcProvider(config, 'password')).toBe(false);
    expect(isEnabledOidcProvider(config, 'github')).toBe(false);
  });
});
