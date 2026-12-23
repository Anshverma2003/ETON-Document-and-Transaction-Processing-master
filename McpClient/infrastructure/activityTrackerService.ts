import { Logger } from "../utilities/logger";
import { AppConstants } from "../utilities/appConstants";

interface ActivityTrackerUpdate {
  tenantId: string;
  documentId: string;
  siteUrl: string;
  status?: string;
  documentUrl?: string;
  originalName?: string;
  newName?: string;
  documentType?: string;
  relationship?: string;
  relId?: string;
  entity?: string;
  edtId?: string;
  security?: string;
  secId?: string;
  marketValue?: string;
  transferAmount?: string;
  date?: string;
  remarks?: string;
  signature?: string;
  timestamp?: string;
  accountId?: string;
  account?: string;
  uniqueFile?: string;
}

export class ActivityTrackerService {
  private readonly fileStatusUpdateUrl: string;

  constructor(fileStatusUpdateUrl?: string) {
    this.fileStatusUpdateUrl = fileStatusUpdateUrl || process.env[AppConstants.ENV.FILE_STATUS_UPDATE_URL] || "";
    
    if (!this.fileStatusUpdateUrl) {
      Logger.warn("FILE_STATUS_UPDATE_URL not configured - activity tracker updates will be skipped", "ActivityTrackerService");
    }
  }

  async updateActivityTracker(
    tenantId: string,
    documentId: string,
    siteUrl: string,
    classificationData: any,
    originalFileName?: string,
    status: string = AppConstants.AGENT.STATUS_COMPLETE,
    remarks?: string
  ): Promise<void> {
    if (!this.fileStatusUpdateUrl) {
      Logger.debug("Skipping activity tracker update - URL not configured", "ActivityTrackerService");
      return;
    }

    try {
      Logger.info(`Updating activity tracker for documentId: ${documentId}`, "ActivityTrackerService");

      // Map classification data to activity tracker fields
      const update: ActivityTrackerUpdate = {
        tenantId,
        documentId,
        siteUrl,
        status,
        remarks,
        originalName: originalFileName || classificationData.documentName,
        // newName: populated by rename tool
        documentType: classificationData.documentSubType || classificationData.DocumentSubType || classificationData.SubType,
        // relationship: empty for now
        // relId: populated by upload tool
        entity: classificationData.entityName || classificationData.edt_name,
        edtId: classificationData.edt_id,
        security: classificationData.securityName || classificationData.ism_desc,
        secId: classificationData.ism_row_id,
      };

      // Map financial fields
      if (classificationData.EndingMarketValue) {
        update.marketValue = String(classificationData.EndingMarketValue);
      }
      if (classificationData.PaymentAmount) {
        update.transferAmount = String(classificationData.PaymentAmount);
      }

      // Legacy: Map entity from EntityList array if available
      if (!update.entity && classificationData.EntityList && Array.isArray(classificationData.EntityList) && classificationData.EntityList.length > 0) {
        const firstEntity = classificationData.EntityList[0];
        update.entity = firstEntity.Entity;
      }

      Logger.debug(`Activity tracker payload: ${JSON.stringify(update, null, 2)}`, "ActivityTrackerService");

      const response = await fetch(this.fileStatusUpdateUrl, {
        method: "POST",
        headers: {
          [AppConstants.HTTP.CONTENT_TYPE]: AppConstants.HTTP.APPLICATION_JSON,
        },
        body: JSON.stringify(update),
      });

      if (!response.ok) {
        const errorText = await response.text();
        Logger.error(`Activity tracker update failed with status ${response.status}: ${errorText}`, "ActivityTrackerService");
        return;
      }

      Logger.info(`Activity tracker updated successfully for documentId: ${documentId}`, "ActivityTrackerService");
    } catch (error) {
      Logger.error(`Failed to update activity tracker: ${error}`, "ActivityTrackerService");
      // Don't throw - activity tracker updates should never break the main flow
    }
  }
}
