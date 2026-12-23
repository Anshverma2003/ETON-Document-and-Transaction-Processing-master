export interface FetchDocumentRequest {
  tenantId: string;
  documentId: string;
  documentUrl: string;
  siteUrl?: string;
  fileName?: string;
}

export interface FetchDocumentResponse {
  documentId: string;
  fileName: string;
  tenantId: string;
  contentType: string;
  contentMarkdown: string;
  pageCount?: number;
  fetchedAt: string;
}