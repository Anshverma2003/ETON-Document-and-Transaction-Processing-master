/**
 * Activity Tracker fields for Excel updates
 * Only include fields that are available at the time of the call
 */
export interface ActivityTrackerUpdate {
  // Required fields
  tenantId: string;
  documentId: string;
  siteUrl: string;
  
  // Excel tracker fields - all optional, include what's available
  status?: string;                 // e.g., "Document Uploaded", "Reading", "Classifying"
  originalName?: string;           // Original file name from SharePoint
  newName?: string;                // Renamed file name
  documentType?: string;           // Classified document type
  documentSubType?: string;        // Classified document subtype
  relationship?: string;           // Relationship name
  relId?: string;                  // Relationship ID
  entity?: string;                 // Entity name
  edtId?: string;                  // Entity ID
  security?: string;               // Security name
  secId?: string;                  // Security ID
  marketValue?: number;            // Market value amount
  transferAmount?: number;         // Transfer amount
  date?: string;                   // Document date
  remarks?: string;                // Processing remarks/errors
  signature?: string;              // Document signature/hash
  timestamp?: string;              // Processing timestamp (ISO string)
  accountId?: string;              // Account ID
  account?: string;                // Account name
  uniqueFile?: string;             // Unique file identifier
  documentUrl?: string;            // SharePoint document URL
}

export interface FileStatusUpdateRequest extends ActivityTrackerUpdate {}

export interface FileStatusUpdateResponse {
  documentId: string;
  status?: string;
  enqueued: boolean;
  enqueuedAt: string;
}
