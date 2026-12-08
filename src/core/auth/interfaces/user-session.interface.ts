export class UserSession {
  sub!: string;
  email!: string;
  roles!: string[];
  permissions!: string[];
  jti?: string;
  exp?: number;
}
