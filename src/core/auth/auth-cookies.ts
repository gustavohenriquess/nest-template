import type { Response } from 'express';

// Only refresh and logout read the refresh token, so the browser sends it to
// the auth routes alone (global prefix 'api' + URI version 'v1')
export const REFRESH_COOKIE_PATH = '/api/v1/auth';
// Cookies set before the path restriction live on '/', so they get cleared too
export const LEGACY_COOKIE_PATH = '/';

export interface AuthCookieOptions {
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'lax';
}

export function authCookieOptions(
  nodeEnv: string | undefined,
): AuthCookieOptions {
  return { httpOnly: true, secure: nodeEnv === 'production', sameSite: 'lax' };
}

// Logout, and a password change of the caller, whose sessions are all revoked
export function clearAuthCookies(
  res: Response,
  options: AuthCookieOptions,
): void {
  res.clearCookie('accessToken', options);
  res.clearCookie('refreshToken', { ...options, path: REFRESH_COOKIE_PATH });
  res.clearCookie('refreshToken', { ...options, path: LEGACY_COOKIE_PATH });
}
