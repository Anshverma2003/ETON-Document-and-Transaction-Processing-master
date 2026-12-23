import { app, HttpRequest, HttpResponseInit, InvocationContext } from "@azure/functions";
import { enqueueActivityTrackerUpdate } from "../services/queuePublisher";
import type { ActivityTrackerUpdate, ActivityTrackerUpdateResponse } from "../models/sharePointModels";

async function activityStatusUpdateHandler(
  request: HttpRequest,
  context: InvocationContext
): Promise<HttpResponseInit> {
  context.log("activityStatusUpdateHandler triggered");

  let body: ActivityTrackerUpdate;
  try {
    body = (await request.json()) as ActivityTrackerUpdate;
  } catch {
    context.error("Failed to parse request body");
    return { status: 400, jsonBody: { error: "Invalid JSON body" } };
  }

  if (!body?.tenantId || !body?.documentId || !body?.siteUrl) {
    return {
      status: 400,
      jsonBody: { error: "Missing required fields: tenantId, documentId, and siteUrl" },
    };
  }

  context.log(
    `Enqueuing status update for tenant=${body.tenantId} documentId=${body.documentId} status=${body.status ?? "N/A"}`
  );

  try {
    if (!body.timestamp) {
      body.timestamp = new Date().toISOString();
    }

    await enqueueActivityTrackerUpdate(body);

    const response: ActivityTrackerUpdateResponse = {
      documentId: body.documentId,
      status: body.status,
      enqueued: true,
      enqueuedAt: new Date().toISOString(),
    };

    context.log(`Activity tracker update enqueued for documentId=${body.documentId}`);
    return { status: 200, jsonBody: response };
  } catch (error) {
    context.error(`Failed to enqueue activity tracker update: ${error}`);
    return { status: 500, jsonBody: { error: "Internal server error" } };
  }
}

app.http("activityStatusUpdateHandler", {
  methods: ["POST"],
  authLevel: "function",
  route: "fileStatusUpdate",
  handler: activityStatusUpdateHandler,
});
