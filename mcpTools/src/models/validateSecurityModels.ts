import type { ValidTagEntity, ValidTagsConfig } from "./validTagsModels";

export interface ValidateSecurityRequest {
  tenantId: string;
  documentId: string;
  siteUrl: string;
  documentUrl?: string;
  originalName?: string;
  tags: ValidTagsConfig | string;
  extractedEntities: ValidTagEntity[] | string;
}

export interface ValidSecurityConfigItem {
  id: number;
  name: string;
}

export interface ValidSecurityConfig {
  assets: ValidSecurityConfigItem[];
}

export interface ValidateSecurityResponse {
  matchedSecurities: ValidSecurityConfigItem[];
}
