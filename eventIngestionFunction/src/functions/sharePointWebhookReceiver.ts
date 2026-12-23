import { app, HttpRequest, HttpResponseInit, InvocationContext } from "@azure/functions";
import { enqueueSharePointNotification } from "../services/queuePublisher";
import { validateClientState } from "../utilities/webhookSecurity";
import type { SharePointNotification } from "../models/sharePointModels";

async function sharePointWebhookReceiver(
  request: HttpRequest,
  context: InvocationContext
): Promise<HttpResponseInit> {
  try {
    const validationToken = request.query.get("validationtoken");
    if (validationToken) {
      return { status: 200, headers: { "Content-Type": "text/plain" }, body: validationToken };
    }

    if (request.method !== "POST") {
      return { status: 405, body: "Method Not Allowed" };
    }

    let payload: { value: SharePointNotification[] };
    try {
      payload = (await request.json()) as { value: SharePointNotification[] };
    } catch {
      context.error("Failed to parse webhook payload");
      return { status: 400, body: "Invalid JSON payload" };
    }

    if (!payload?.value?.length) {
      return { status: 400, body: "Empty notification payload" };
    }

    const results = await Promise.allSettled(
      payload.value.map(async (notification) => {
        if (!validateClientState(notification.tenantId, notification.clientState)) {
          context.warn(
            `Invalid clientState for tenant ${notification.tenantId}, subscription ${notification.subscriptionId}. Skipping.`
          );
          return;
        }

        await enqueueSharePointNotification(notification);
        context.log(
          `Enqueued notification for tenant: ${notification.tenantId}, resource: ${notification.resource}`
        );
      })
    );

    results.forEach((result, i) => {
      if (result.status === "rejected") {
        context.error(`Failed to enqueue notification ${i}: ${result.reason}`);
      }
    });

    return { status: 202, body: "Accepted" };
  } catch (err) {
    context.error(`Unexpected error in sharePointWebhookReceiver: ${err}`);
    return { status: 500, body: "Internal Server Error" };
  }
}

app.http("sharePointWebhookReceiver", {
  methods: ["GET", "POST"],
  authLevel: "anonymous",
  route: "webhook/sharepoint",
  handler: sharePointWebhookReceiver,
});
