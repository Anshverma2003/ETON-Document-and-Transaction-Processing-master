export interface MessageHistory {
  role: "user" | "assistant";
  content: string;
}

export interface DocumentMetadata {
  tenantId?: string;
  fileName?: string;
  documentId?: string;
  siteUrl?: string;
  documentUrl?: string;
}

export interface ChatRequestDto {
  message: string;
  sessionId?: string;
  history?: MessageHistory[];
  metadata?: DocumentMetadata;
}
