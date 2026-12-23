import { AppConstants } from "../utilities/appConstants";
import { ApiConstants } from "../utilities/apiConstants";
import type {
  ContentExtractionRequest,
  ContentExtractionResponse,
  AnalyzeOperationResult,
} from "../models/contentExtractionModels";

const POLL_INTERVAL_MS = 2000;
const MAX_POLL_ATTEMPTS = 30;

async function submitAnalysis(
  base64Source: string,
  endpoint: string,
  key: string
): Promise<string> {
  const url =
    `${endpoint.replace(/\/$/, "")}/${ApiConstants.DOCUMENT_INTELLIGENCE.ANALYZE_PATH}` +
    `?outputContentFormat=markdown&api-version=${ApiConstants.DOCUMENT_INTELLIGENCE.API_VERSION}`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Ocp-Apim-Subscription-Key": key,
    },
    body: JSON.stringify({ base64Source }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `Document Intelligence submission failed: ${response.status} ${response.statusText} — ${errorText}`
    );
  }

  const operationLocation = response.headers.get("Operation-Location");
  if (!operationLocation) {
    throw new Error(
      "Document Intelligence did not return an Operation-Location header."
    );
  }

  return operationLocation;
}

async function pollForResult(
  operationLocation: string,
  key: string
): Promise<AnalyzeOperationResult> {
  for (let attempt = 1; attempt <= MAX_POLL_ATTEMPTS; attempt++) {
    await new Promise<void>((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));

    const response = await fetch(operationLocation, {
      headers: { "Ocp-Apim-Subscription-Key": key },
    });

    if (!response.ok) {
      throw new Error(
        `Failed to poll Document Intelligence result (attempt ${attempt}): ${response.status} ${response.statusText}`
      );
    }

    const result = await response.json() as AnalyzeOperationResult;

    if (result.status === "succeeded") return result;

    if (result.status === "failed") {
      const message = result.error?.message ?? "Unknown error";
      throw new Error(`Document Intelligence analysis failed: ${message}`);
    }
  }

  const timeoutSeconds = (MAX_POLL_ATTEMPTS * POLL_INTERVAL_MS) / 1000;
  throw new Error(`Document Intelligence analysis timed out after ${timeoutSeconds}s.`);
}

export async function extractContent(
  request: ContentExtractionRequest
): Promise<ContentExtractionResponse> {
  const endpoint = process.env[AppConstants.ENV.DOCUMENT_INTELLIGENCE_ENDPOINT];
  const key = process.env[AppConstants.ENV.DOCUMENT_INTELLIGENCE_KEY];

  if (!endpoint || !key) {
    throw new Error(
      "Missing Document Intelligence credentials: DOCUMENT_INTELLIGENCE_ENDPOINT and DOCUMENT_INTELLIGENCE_KEY must be set."
    );
  }

  const operationLocation = await submitAnalysis(request.contentBase64, endpoint, key);
  const result = await pollForResult(operationLocation, key);

  if (!result.analyzeResult) {
    throw new Error(
      "Document Intelligence returned no analyzeResult despite a succeeded status."
    );
  }

  return {
    documentId: request.documentId,
    fileName: request.fileName,
    tenantId: request.tenantId,
    contentMarkdown: result.analyzeResult.content,
    pageCount: result.analyzeResult.pages.length,
    extractedAt: new Date().toISOString(),
  };
}
