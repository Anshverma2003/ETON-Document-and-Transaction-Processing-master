import { extractContent } from "./documentIntelligenceService";
import type {
  FetchDocumentRequest,
  FetchDocumentResponse,
} from "../models/fetchDocumentModels";

const FALLBACK_CONTENT_TYPE = "application/octet-stream";

function isTextBased(contentType: string): boolean {
  return (
    contentType.startsWith("text/") ||
    contentType.includes("json") ||
    contentType === "application/xml"
  );
}

export async function fetchDocument(
  request: FetchDocumentRequest
): Promise<FetchDocumentResponse> {
  if (!request.documentUrl) {
    throw new Error("documentUrl is required — cannot fetch document without a download URL.");
  }

  const response = await fetch(request.documentUrl);

  if (!response.ok) {
    throw new Error(
      `Failed to download document "${request.documentId}": ${response.status} ${response.statusText}`
    );
  }

  const contentType = response.headers.get("content-type") ?? FALLBACK_CONTENT_TYPE;
  const fileName = request.fileName ?? request.documentId;

  let contentMarkdown = "";
  let pageCount: number | undefined;

  if (isTextBased(contentType)) {
    contentMarkdown = await response.text();
  } else {
    const buffer = await response.arrayBuffer();
    const contentBase64 = Buffer.from(buffer).toString("base64");
    const extracted = await extractContent({
      tenantId: request.tenantId,
      documentId: request.documentId,
      fileName,
      contentBase64,
    });
    contentMarkdown = extracted.contentMarkdown;
    pageCount = extracted.pageCount;
  }

  return {
    documentId: request.documentId,
    fileName,
    tenantId: request.tenantId,
    contentType,
    contentMarkdown,
    pageCount,
    fetchedAt: new Date().toISOString(),
  };
}
