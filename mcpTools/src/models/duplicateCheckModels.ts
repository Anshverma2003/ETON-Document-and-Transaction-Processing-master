export interface DuplicateCheckRequest {
  tenantId: string;
  siteUrl: string;
  documentId: string;
  fileName: string;
}

export interface DuplicateCheckResponse {
  documentId: string;
  fileName: string;
  isDuplicate: boolean;
  movedToDuplicate: boolean;
  checkedAt: string;
}
