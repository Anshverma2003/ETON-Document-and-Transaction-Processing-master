import { app, HttpRequest, HttpResponseInit } from "@azure/functions";
import { getValidTagsConfig } from "../services/blobStorageService";
import type { ValidTagsRequest } from "../models/validTagsModels";
import { Logger } from "../utilities/logger";
import { enrichSpan } from "../utilities/telemetry";

async function fetchValidTagsTool(
  request: HttpRequest
): Promise<HttpResponseInit> {
  let body: ValidTagsRequest;

  try {
    body = (await request.json()) as ValidTagsRequest;
  } catch {
    Logger.error("fetchValidTagsTool", new Error("Failed to parse request body"));
    return { status: 400, jsonBody: { error: "Invalid JSON body" } };
  }

  if (!body?.tenantId) {
    return {
      status: 400,
      jsonBody: { error: "Missing required field: tenantId" },
    };
  }

  enrichSpan("fetchValidTagsTool", body);

  try {
    const result = await getValidTagsConfig(body.tenantId);
    return { status: 200, jsonBody: result };
  } catch (error) {
    Logger.error("fetchValidTagsTool", error, { tenantId: body.tenantId });
    return { status: 500, jsonBody: { error: "Internal server error" } };
  }
}

app.http("fetchValidTags", {
  methods: ["POST"],
  authLevel: "function",
  route: "fetchValidTags",
  handler: fetchValidTagsTool,
});
