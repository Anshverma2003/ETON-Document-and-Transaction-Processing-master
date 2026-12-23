export interface TenantPromptRequest {
  tenantId: string;
}

export interface DocumentTypeConfig {
  documentTypeId: number;
  documentType: string;
  requiredFields: string[];
}

export interface TenantPromptResponse {
  tenantId: string;
  systemPrompt: string;
  documentTypes?: DocumentTypeConfig[]; // Optional - added by ClassifyToolFn
  retrievedAt: string;
}