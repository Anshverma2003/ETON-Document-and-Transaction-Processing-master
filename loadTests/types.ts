export interface SiteInfo {
    name: string;
    siteId: string;
    driveId: string;
}

export interface UploadedFileInfo {
    fileName: string;
    siteId: string;
    driveId: string;
}

export interface DocumentProcessingMessage {
    tenantId: string;
    siteUrl: string;
    resource: string;
    clientState: string;
    receivedAt: string;
    documentId?: string;
    documentUrl?: string;
    fileName?: string;
}

export interface DocumentStatus {
    documentId: string;
    fileName: string;
    siteUrl: string;
    uploadStatus: "success" | "failed";
    enqueuedStatus: "found" | "not_found";
    timestamp: string;
}

export interface LoadTestResult {
    totalRequests: number;
    successfulRequests: number;
    failedRequests: number;
    messagesInQueue: number;
    matchedMessages: number;
    maxMatchedMessages: number;
    durationMs: number;
    passed: boolean;
    documentStatuses: DocumentStatus[];
}
