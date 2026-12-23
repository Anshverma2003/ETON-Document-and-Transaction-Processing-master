import type { McpDocumentRequest } from "../models/sharePointModels";
import { ErrorMessages } from "../utilities/errorMessages";

export async function triggerDocumentProcessing(request: McpDocumentRequest): Promise<void> {
  const baseUrl = process.env.MCP_CLIENT_URL;
  if (!baseUrl) throw new Error(ErrorMessages.CONFIG.MCP_CLIENT_URL_NOT_CONFIGURED);

  let fullSiteUrl = request.siteUrl;
  if (request.siteUrl && !request.siteUrl.startsWith("http") && request.documentUrl) {
    try {
      const docUrl = new URL(request.documentUrl);
      fullSiteUrl = `${docUrl.protocol}//${docUrl.hostname}${request.siteUrl}`;
    } catch {
      // keep original siteUrl
    }
  }

  const body = {
    message: `Process document for tenant ${request.tenantId} from SharePoint site ${fullSiteUrl}. File name: ${request.fileName}. Document ID: ${request.documentId}. Download URL: ${request.documentUrl}.`,
    sessionId: request.documentId,
    metadata: {
      tenantId: request.tenantId,
      fileName: request.fileName,
      documentId: request.documentId,
      siteUrl: fullSiteUrl,
      documentUrl: request.documentUrl,
    },
  };

  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`McpClient returned ${response.status}: ${errorText}`);
  }
}
