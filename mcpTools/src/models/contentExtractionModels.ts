export interface ContentExtractionRequest {
  tenantId: string;
  documentId: string;
  fileName: string;
  contentBase64: string;
  contentType?: string;
}

export interface ContentExtractionResponse {
  documentId: string;
  fileName: string;
  tenantId: string;
  contentMarkdown: string;
  pageCount: number;
  extractedAt: string;
}

export interface AnalyzeOperationResult {
  status: "notStarted" | "running" | "succeeded" | "failed";
  analyzeResult?: {
    content: string;
    pages: Array<{ pageNumber: number }>;
  };
  error?: {
    code: string;
    message: string;
  };
}