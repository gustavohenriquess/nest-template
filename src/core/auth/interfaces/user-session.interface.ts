export interface UserSession {
  sub: string;
  email: string;
  roles: string[];
  permissions: string[];
  jti?: string;
  sid?: string;
  exp?: number;
}
