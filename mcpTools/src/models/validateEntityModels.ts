import type { ValidTagsConfig, ValidTagEntity } from "./validTagsModels";

export interface ValidateEntityRequest {
  tenantId: string;
  documentId: string;
  siteUrl: string;
  documentUrl?: string;
  originalName?: string;
  tags: ValidTagsConfig | string;
  extractedEntities: ValidTagEntity[] | string;
}

export interface ValidEntityConfigItem {
  id: number;
  name: string;
}

export interface ValidEntityConfig {
  entities: ValidEntityConfigItem[];
  allowedEntityTypes?: string[];
}

export interface ValidateEntityResponse {
  matchedEntities: ValidEntityConfigItem[];
}