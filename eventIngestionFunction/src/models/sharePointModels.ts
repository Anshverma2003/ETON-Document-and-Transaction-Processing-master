export interface SharePointNotification {
  subscriptionId: string;
  clientState: string;
  expirationDateTime: string;
  resource: string;
  tenantId: string;
  siteUrl: string;
  webId: string;
}

export interface DocumentMetadata {
  documentId: string;
  documentUrl: string;
  fileName: string;
}

export interface DocumentProcessingBatch {
  tenantId: string;
  siteUrl: string;
  resource: string;
  receivedAt: string;
  documents: DocumentMetadata[];
}

export interface McpDocumentRequest {
  tenantId: string;
  siteUrl: string;
  documentId: string;
  documentUrl: string;
  fileName: string;
}

export interface ActivityTrackerUpdate {
  tenantId: string;
  documentId: string;
  siteUrl: string;
  status?: string;
  originalName?: string;
  newName?: string;
  documentType?: string;
  documentSubType?: string;
  relationship?: string;
  relId?: string;
  entity?: string;
  edtId?: string;
  security?: string;
  secId?: string;
  marketValue?: number;
  transferAmount?: number;
  date?: string;
  remarks?: string;
  signature?: string;
  timestamp?: string;
  accountId?: string;
  account?: string;
  uniqueFile?: string;
  documentUrl?: string;
}

export interface ActivityTrackerUpdateResponse {
  documentId: string;
  status?: string;
  enqueued: boolean;
  enqueuedAt: string;
}
