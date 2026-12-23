import { app } from "@azure/functions";

app.setup({
  enableHttpStream: true,
});

import "./functions/healthCheck";
import "./functions/sharePointWebhookReceiver";
import "./functions/documentProcessingWorker";
import "./functions/activityStatusUpdateHandler";
import "./functions/activityTrackerQueueConsumer";
