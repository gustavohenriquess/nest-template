/** An account at an external OIDC provider (Google, Apple, Entra ID). */
export interface ExternalIdentityData {
  provider: string;
  subject: string;
  email: string | null;
  tenantId: string | null;
}
