import type { ActivityTrackerUpdate } from "../models/sharePointModels";
import { getTenantCredentials } from "./keyVaultService";
import { DelegatedGraphApiClient } from "./graphApiClient";
import { ErrorMessages } from "../utilities/errorMessages";

function parseStartRow(address?: string): number {
  if (!address) return 1;
  const match = address.match(/![A-Z]+(\d+)(?::[A-Z]+\d+)?$/i);
  return match ? Number(match[1]) || 1 : 1;
}

export async function updateActivityTrackerFull(update: ActivityTrackerUpdate): Promise<void> {
  if (!update.siteUrl) {
    throw new Error(ErrorMessages.VALIDATION.MISSING_SITE_URL_IN_UPDATE);
  }

  const { username, password } = await getTenantCredentials(update.tenantId);
  const client = new DelegatedGraphApiClient(update.tenantId, username, password);

  const siteId = await client.getSiteId(update.siteUrl);
  const driveId = await client.getDriveId(siteId);
  const itemId = await client.getTrackerItemId(siteId, driveId);
  const sessionId = await client.createWorkbookSession(driveId, itemId);

  try {
    const worksheetId = await client.getWorksheetId(driveId, itemId, sessionId);
    const usedRange = await client.getUsedRange(driveId, itemId, worksheetId, sessionId);

    const now = update.timestamp || new Date().toISOString();

    // Columns A–U match the ActivityTracker Excel schema (21 columns)
    const newRow: (string | number | null)[] = [
      update.status || "",
      update.originalName || "",
      update.newName || "",
      update.documentType || "",
      "",                               // E: reserved column
      update.documentId,
      update.relationship || "",
      update.relId || "",
      update.entity || "",
      update.edtId || "",
      update.security || "",
      update.secId || "",
      update.marketValue ?? "",
      update.transferAmount ?? "",
      update.date || "",
      update.remarks || "",
      update.signature || "",
      now,
      update.accountId || "",
      update.account || "",
      update.uniqueFile || "",
    ];

    if (!usedRange?.values || usedRange.values.length === 0) {
      await client.writeRow(driveId, itemId, worksheetId, 2, newRow, sessionId);
      return;
    }

    const startRow = parseStartRow(usedRange.address);
    const values = usedRange.values;
    let targetRow: number | null = null;

    for (let i = 1; i < values.length; i++) {
      const existingDocId = String(values[i]?.[5] ?? "").trim();
      if (existingDocId === update.documentId) {
        targetRow = startRow + i;
        const existingRow = values[i];
        for (let col = 0; col < newRow.length; col++) {
          if (newRow[col] === "" || newRow[col] === null) {
            const existing = existingRow[col];
            if (existing !== undefined && existing !== null) {
              newRow[col] = typeof existing === "number" ? existing : String(existing);
            }
          }
        }
        break;
      }
    }

    if (targetRow === null) {
      targetRow = startRow + values.length;
    }

    await client.writeRow(driveId, itemId, worksheetId, targetRow, newRow, sessionId);
  } finally {
    await client.closeWorkbookSession(driveId, itemId, sessionId);
  }
}
