export const ErrorMessages = {
  CONFIG: {
    AZURE_SERVICE_BUS_QUEUE_NAME_NOT_CONFIGURED: "AZURE_SERVICE_BUS_QUEUE_NAME is not configured.",
    AZURE_SERVICE_BUS_CONNECTION_STRING_NOT_SET: "AZURE_SERVICE_BUS_CONNECTION_STRING must be set.",
    ACTIVITY_TRACKER_QUEUE_NAME_NOT_SET: "ACTIVITY_TRACKER_QUEUE_NAME must be set.",
    AZURE_STORAGE_CONNECTION_STRING_NOT_CONFIGURED: "AZURE_STORAGE_CONNECTION_STRING is not configured.",
    MCP_CLIENT_URL_NOT_CONFIGURED: "MCP_CLIENT_URL is not configured.",
    KEY_VAULT_URL_NOT_SET: "Missing KEY_VAULT_URL environment variable.",
    WEBHOOK_MASTER_SECRET_NOT_CONFIGURED: "WEBHOOK_MASTER_SECRET environment variable is not configured.",
    SHAREPOINT_CLIENT_ID_MISSING: "Missing SHAREPOINT_CLIENT_ID.",
  },
  VALIDATION: {
    MALFORMED_ACTIVITY_TRACKER_MESSAGE: "Malformed message — missing tenantId, documentId, or siteUrl",
    MALFORMED_NOTIFICATION_MESSAGE: "Malformed notification message — missing tenantId, siteUrl, or resource",
    TENANT_ID_REQUIRED: "tenantId is required to fetch changed documents.",
    MISSING_SHAREPOINT_CREDENTIALS: "Missing SharePoint credentials: SHAREPOINT_CLIENT_ID and SHAREPOINT_CLIENT_SECRET must be set.",
    MISSING_SITE_URL_IN_UPDATE: "Missing siteUrl in ActivityTrackerUpdate.",
  },
  GRAPH: {
    NO_TENANT_DOMAIN: "Could not resolve tenant primary domain from Graph",
    NO_WORKSHEET_FOUND: "No worksheet found in ActivityTracker.xlsx",
  },
} as const;
