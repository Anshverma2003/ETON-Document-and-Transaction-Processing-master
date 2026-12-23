import { app, InvocationContext } from "@azure/functions";
import type { ActivityTrackerUpdate } from "../models/sharePointModels";
import { updateActivityTrackerFull } from "../services/activityTrackerService";
import { AppConstants } from "../utilities/appConstants";
import { ErrorMessages } from "../utilities/errorMessages";

async function activityTrackerQueueConsumer(
  message: unknown,
  context: InvocationContext
): Promise<void> {
  const update = message as ActivityTrackerUpdate;

  if (!update?.tenantId || !update?.documentId || !update?.siteUrl) {
    context.error(`Malformed message — missing required fields: ${JSON.stringify(update)}`);
    throw new Error(ErrorMessages.VALIDATION.MALFORMED_ACTIVITY_TRACKER_MESSAGE);
  }

  context.log(`Processing activity tracker update for documentId: ${update.documentId}`);

  try {
    await updateActivityTrackerFull(update);
    context.log(`Activity tracker updated for documentId: ${update.documentId}`);
  } catch (error) {
    context.error(`Failed to update activity tracker for ${update.documentId}: ${error}`);
    throw error;
  }
}

app.serviceBusQueue("activityTrackerQueueConsumer", {
  connection: "AZURE_SERVICE_BUS_CONNECTION_STRING",
  queueName: process.env[AppConstants.ENV.ACTIVITY_TRACKER_QUEUE_NAME]!,
  isSessionsEnabled: true,
  handler: activityTrackerQueueConsumer,
});
