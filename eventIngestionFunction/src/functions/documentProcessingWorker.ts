import { app, InvocationContext } from "@azure/functions";
import pLimit from "p-limit";
import type { SharePointNotification } from "../models/sharePointModels";
import { getChangedDocuments } from "../services/sharePointChangesService";
import { DeltaTokenService } from "../services/deltaTokenService";
import { triggerDocumentProcessing } from "../services/mcpClient";
import { AppConstants } from "../utilities/appConstants";
import { ErrorMessages } from "../utilities/errorMessages";

const queueName = process.env[AppConstants.ENV.AZURE_SERVICE_BUS_QUEUE_NAME];
if (!queueName) throw new Error(ErrorMessages.CONFIG.AZURE_SERVICE_BUS_QUEUE_NAME_NOT_CONFIGURED);

const concurrencyLimit = parseInt(
  process.env[AppConstants.ENV.MCP_CONCURRENCY_LIMIT] ?? String(AppConstants.DEFAULTS.MCP_CONCURRENCY_LIMIT),
  10
);
const limit = pLimit(concurrencyLimit);
const deltaTokenService = new DeltaTokenService();

const BATCH_SIZE = AppConstants.DEFAULTS.DOCUMENT_PROCESSING_BATCH_SIZE;

async function documentProcessingWorker(
  message: unknown,
  context: InvocationContext
): Promise<void> {
  const notification = message as SharePointNotification;

  if (!notification?.tenantId || !notification?.siteUrl || !notification?.resource) {
    context.error(`Malformed notification message — missing required fields: ${JSON.stringify(notification)}`);
    throw new Error(ErrorMessages.VALIDATION.MALFORMED_NOTIFICATION_MESSAGE);
  }

  context.log(
    `Processing notification for tenant: ${notification.tenantId}, site: ${notification.siteUrl}`
  );

  const changedDocs = await getChangedDocuments(
    notification.siteUrl,
    notification.resource,
    notification.tenantId,
    deltaTokenService
  );

  if (!changedDocs.length) {
    context.log(`No new files for resource: ${notification.resource}`);
    return;
  }

  context.log(`Found ${changedDocs.length} document(s) — processing in batches of ${BATCH_SIZE}`);

  for (let i = 0; i < changedDocs.length; i += BATCH_SIZE) {
    const batch = changedDocs.slice(i, i + BATCH_SIZE);
    const batchNumber = Math.floor(i / BATCH_SIZE) + 1;

    context.log(`Processing batch ${batchNumber}: ${batch.length} document(s)`);

    const results = await Promise.allSettled(
      batch.map((doc) =>
        limit(() => {
          context.log(`Triggering MCP for: ${doc.fileName} (${doc.documentId})`);
          return triggerDocumentProcessing({
            tenantId: notification.tenantId,
            siteUrl: notification.siteUrl,
            documentId: doc.documentId,
            documentUrl: doc.documentUrl,
            fileName: doc.fileName,
          });
        })
      )
    );

    const failed = results.filter(
      (r): r is PromiseRejectedResult => r.status === "rejected"
    );

    if (failed.length > 0) {
      failed.forEach((r) =>
        context.error(`Document processing failed in batch ${batchNumber}: ${r.reason}`)
      );
      throw new Error(
        `${failed.length}/${batch.length} documents failed in batch ${batchNumber} — processing halted`
      );
    }
  }

  context.log(
    `Successfully processed ${changedDocs.length} document(s) for tenant ${notification.tenantId}`
  );
}

app.serviceBusQueue("documentProcessingWorker", {
  connection: "AZURE_SERVICE_BUS_CONNECTION_STRING",
  queueName,
  isSessionsEnabled: true,
  handler: documentProcessingWorker,
});
