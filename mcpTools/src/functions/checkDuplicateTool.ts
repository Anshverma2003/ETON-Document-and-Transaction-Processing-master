import { app, HttpRequest, HttpResponseInit } from "@azure/functions";
import { checkDuplicate } from "../services/duplicateCheckService";
import type { DuplicateCheckRequest } from "../models/duplicateCheckModels";
import { Logger } from "../utilities/logger";
import { enrichSpan } from "../utilities/telemetry";

async function checkDuplicateTool(
  request: HttpRequest
): Promise<HttpResponseInit> {
  let body: DuplicateCheckRequest;

  try {
    body = await request.json() as DuplicateCheckRequest;
  } catch {
    Logger.error("checkDuplicateTool", new Error("Failed to parse request body"));
    return { status: 400, jsonBody: { error: "Invalid JSON body" } };
  }

  if (!body?.tenantId || !body?.siteUrl || !body?.documentId || !body?.fileName) {
    return {
      status: 400,
      jsonBody: { error: "Missing required fields: tenantId, siteUrl, documentId, fileName" },
    };
  }

  enrichSpan("checkDuplicateTool", body);

  Logger.info(`checkDuplicateTool tenant=${body.tenantId} doc=${body.documentId} file=${body.fileName}`, "checkDuplicateTool", { tenantId: body.tenantId, documentId: body.documentId });

  try {
    const result = await checkDuplicate(body);
    Logger.info(`isDuplicate=${result.isDuplicate} movedToDuplicate=${result.movedToDuplicate}`, "checkDuplicateTool", { tenantId: body.tenantId, documentId: body.documentId });
    return { status: 200, jsonBody: result };
  } catch (error) {
    Logger.error("checkDuplicateTool", error, { tenantId: body.tenantId, documentId: body.documentId });
    return { status: 500, jsonBody: { error: "Internal server error" } };
  }
}

app.http("checkDuplicate", {
  methods: ["POST"],
  authLevel: "function",
  route: "duplicatecheck",
  handler: checkDuplicateTool,
});
