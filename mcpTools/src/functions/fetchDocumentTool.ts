import { app, HttpRequest, HttpResponseInit } from "@azure/functions";
import { fetchDocument } from "../services/sharePointService";
import { AppConstants } from "../utilities/appConstants";
import { callFileStatusUpdate } from "../utilities/statusUpdateHelper";
import type { FetchDocumentRequest } from "../models/fetchDocumentModels";
import { enrichSpan, setSpanAttributes } from "../utilities/telemetry";
import { Logger } from "../utilities/logger";

async function fetchDocumentTool(
  request: HttpRequest
): Promise<HttpResponseInit> {
  let body: FetchDocumentRequest;

  try {
    body = await request.json() as FetchDocumentRequest;
  } catch {
    Logger.error("fetchDocumentTool", new Error("Failed to parse request body"));
    return { status: 400, jsonBody: { error: "Invalid JSON body" } };
  }

  if (!body?.tenantId || !body?.documentId || !body?.documentUrl) {
    return {
      status: 400,
      jsonBody: { error: "Missing required fields: tenantId, documentId, documentUrl" },
    };
  }

  enrichSpan("fetchDocumentTool", body);

  Logger.info(`fetchDocumentTool tenant=${body.tenantId} doc=${body.documentId}`, "fetchDocumentTool");

  try {
    const result = await fetchDocument(body);
    Logger.info(`Document fetched: ${result.fileName}`, "fetchDocumentTool");

    setSpanAttributes({ "document.name": result.fileName });

    await callFileStatusUpdate({
      tenantId: body.tenantId,
      documentId: body.documentId,
      siteUrl: body.siteUrl || "",
      status: AppConstants.STATUS.READ_COMPLETE,
      originalName: result.fileName,
      documentUrl: body.documentUrl,
    });

    return { status: 200, jsonBody: result };
  } catch (error) {
    Logger.error("fetchDocumentTool", error);

    await callFileStatusUpdate({
      tenantId: body.tenantId,
      documentId: body.documentId,
      siteUrl: body.siteUrl || "",
      status: AppConstants.STATUS.READ_FAILED,
      remarks: error instanceof Error ? error.message : String(error),
      documentUrl: body.documentUrl,
    });

    return { status: 500, jsonBody: { error: "Internal server error" } };
  }
}

app.http("fetchDocument", {
  methods: ["POST"],
  authLevel: "function",
  route: "fetchDocument",
  handler: fetchDocumentTool,
});
