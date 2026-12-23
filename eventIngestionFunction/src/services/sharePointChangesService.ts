import { AppConstants } from "../utilities/appConstants";
import { ApiConstants } from "../utilities/apiConstants";
import { ErrorMessages } from "../utilities/errorMessages";
import type { IDeltaTokenService } from "./interfaces/iDeltaTokenService";
import { AppOnlyGraphApiClient } from "./graphApiClient";
import type { DocumentMetadata } from "../models/sharePointModels";

function getWatchedFolders(): string[] {
  const raw = process.env[AppConstants.ENV.SHAREPOINT_WATCHED_FOLDERS];
  if (!raw?.trim()) {
    return [...AppConstants.DEFAULTS.SHAREPOINT_WATCHED_FOLDERS];
  }
  return raw
    .split(",")
    .map((f) => f.trim())
    .filter(Boolean);
}

function isInWatchedFolder(parentPath: string, watchedFolders: string[]): boolean {
  return watchedFolders.some(
    (folder) => parentPath.endsWith(`/${folder}`) || parentPath.includes(`/${folder}/`)
  );
}

function extractListId(resource: string): string {
  const parts = resource.split("/");
  const listId = parts[parts.length - 1];
  if (!listId) {
    throw new Error(`Cannot extract list ID from resource: "${resource}"`);
  }
  return listId;
}

export async function getChangedDocuments(
  siteUrl: string,
  resource: string,
  tenantId: string,
  deltaTokenService: IDeltaTokenService
): Promise<DocumentMetadata[]> {
  if (!tenantId) {
    throw new Error(ErrorMessages.VALIDATION.TENANT_ID_REQUIRED);
  }

  const clientId = process.env[AppConstants.ENV.SHAREPOINT_CLIENT_ID];
  const clientSecret = process.env[AppConstants.ENV.SHAREPOINT_CLIENT_SECRET];

  if (!clientId || !clientSecret) {
    throw new Error(ErrorMessages.VALIDATION.MISSING_SHAREPOINT_CREDENTIALS);
  }

  const graphClient = new AppOnlyGraphApiClient(tenantId, clientId, clientSecret);
  const siteId = await graphClient.getSiteId(siteUrl);
  const listId = extractListId(resource);

  const storedDeltaLink = await deltaTokenService.getToken(tenantId, siteUrl, resource);
  const delta = await graphClient.getListDelta(siteId, listId, storedDeltaLink ?? undefined);

  if (delta["@odata.deltaLink"]) {
    await deltaTokenService.saveToken(tenantId, siteUrl, resource, delta["@odata.deltaLink"]);
  }

  const changedItemIds = delta.value
    .filter((item) => !item.driveItem?.deleted)
    .map((item) => item.id);

  const changedDocuments: DocumentMetadata[] = [];
  const watchedFolders = getWatchedFolders();

  for (const itemId of changedItemIds) {
    try {
      const item = await graphClient.getListItemWithDriveItem(siteId, listId, itemId);
      const parentPath = item.driveItem?.parentReference?.path ?? "";
      const isInUploadFolder = isInWatchedFolder(parentPath, watchedFolders);

      if (
        item.driveItem &&
        item.driveItem.file !== undefined &&
        !item.driveItem.deleted &&
        item.driveItem["@microsoft.graph.downloadUrl"] &&
        isInUploadFolder
      ) {
        changedDocuments.push({
          documentId: item.driveItem.id,
          documentUrl: item.driveItem["@microsoft.graph.downloadUrl"]!,
          fileName: item.driveItem.name,
        });
      }
    } catch {
      continue;
    }
  }

  return changedDocuments;
}
