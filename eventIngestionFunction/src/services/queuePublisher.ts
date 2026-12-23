import { ServiceBusClient, ServiceBusSender } from "@azure/service-bus";
import { AppConstants } from "../utilities/appConstants";
import { ErrorMessages } from "../utilities/errorMessages";
import type { ActivityTrackerUpdate, SharePointNotification } from "../models/sharePointModels";

let sbClient: ServiceBusClient | null = null;

function getClient(): ServiceBusClient {
  if (!sbClient) {
    const connectionString = process.env[AppConstants.ENV.AZURE_SERVICE_BUS_CONNECTION_STRING];
    if (!connectionString) {
      throw new Error(ErrorMessages.CONFIG.AZURE_SERVICE_BUS_CONNECTION_STRING_NOT_SET);
    }
    sbClient = new ServiceBusClient(connectionString);
  }
  return sbClient;
}

async function sendToQueue(
  queueName: string,
  body: unknown,
  sessionId: string,
  subject: string
): Promise<void> {
  const sender: ServiceBusSender = getClient().createSender(queueName);
  try {
    await sender.sendMessages({ body, sessionId, contentType: "application/json", subject });
  } finally {
    await sender.close();
  }
}

export async function enqueueSharePointNotification(notification: SharePointNotification): Promise<void> {
  const queueName = process.env[AppConstants.ENV.AZURE_SERVICE_BUS_QUEUE_NAME];
  if (!queueName) throw new Error(ErrorMessages.CONFIG.AZURE_SERVICE_BUS_QUEUE_NAME_NOT_CONFIGURED);
  await sendToQueue(queueName, notification, notification.tenantId, "sharepoint-notification");
}

export async function enqueueActivityTrackerUpdate(message: ActivityTrackerUpdate): Promise<void> {
  const queueName = process.env[AppConstants.ENV.ACTIVITY_TRACKER_QUEUE_NAME];
  if (!queueName) throw new Error(ErrorMessages.CONFIG.ACTIVITY_TRACKER_QUEUE_NAME_NOT_SET);
  await sendToQueue(queueName, message, message.tenantId, "activity-tracker-update");
}
