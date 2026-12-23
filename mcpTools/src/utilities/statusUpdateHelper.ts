import { AppConstants } from "./appConstants";
import { Logger } from "./logger";
import type { ActivityTrackerUpdate } from "../models/fileStatusUpdateModels";

export async function callFileStatusUpdate(
  update: ActivityTrackerUpdate
): Promise<void> {
  const fileStatusUpdateUrl = process.env[AppConstants.ENV.FILE_STATUS_UPDATE_URL];

  if (!fileStatusUpdateUrl) {
    Logger.warn("FILE_STATUS_UPDATE_URL not configured - skipping status update", "statusUpdateHelper");
    return;
  }

  try {
    const response = await fetch(fileStatusUpdateUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(update),
    });

    if (!response.ok) {
      const errorText = await response.text();
      Logger.error("statusUpdateHelper", new Error(`Failed to call fileStatusUpdate: ${response.status} ${errorText}`));
    }
  } catch (error) {
    Logger.error("statusUpdateHelper", error);
  }
}
