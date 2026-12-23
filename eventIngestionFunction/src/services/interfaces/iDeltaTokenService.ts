export interface IDeltaTokenService {
  getToken(tenantId: string, siteUrl: string, resource: string): Promise<string | null>;
  saveToken(tenantId: string, siteUrl: string, resource: string, deltaLink: string): Promise<void>;
}
