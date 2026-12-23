import { ApiConstants } from "../utilities/apiConstants";
import { AppConstants } from "../utilities/appConstants";
import { getSharePointAccessToken, getSharePointDriveId } from "../utilities/sharePointAuthHelper";
import type { DuplicateCheckRequest, DuplicateCheckResponse } from "../models/duplicateCheckModels";

interface GraphDriveItem {
  id: string;
  name: string;
}

interface GraphSite {
  id: string;
}

async function getSiteIdWithFallback(siteUrl: string, accessToken: string): Promise<string> {
  let fullSiteUrl = siteUrl;

  if (!siteUrl.startsWith("http")) {
    const orgRes = await fetch(
      `${ApiConstants.GRAPH.BASE}/organization`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!orgRes.ok) {
      throw new Error(`Failed to resolve tenant info: ${orgRes.status} ${orgRes.statusText}`);
    }
    const org = await orgRes.json() as { value: Array<{ verifiedDomains: Array<{ name: string; isDefault: boolean }> }> };
    const domains = org.value[0]?.verifiedDomains ?? [];
    const primaryDomain = domains.find((d) => d.isDefault)?.name ?? domains.find((d) => d.name.endsWith(".onmicrosoft.com"))?.name;
    if (!primaryDomain) throw new Error("Could not resolve tenant primary domain from Graph");
    const tenantPrefix = primaryDomain.replace(".onmicrosoft.com", "");
    fullSiteUrl = `https://${tenantPrefix}.sharepoint.com${siteUrl}`;
  }

  const url = new URL(fullSiteUrl);
  const res = await fetch(
    `${ApiConstants.GRAPH.BASE}/sites/${url.hostname}:${url.pathname}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  if (!res.ok) {
    throw new Error(`Failed to resolve site "${fullSiteUrl}": ${res.status} ${res.statusText}`);
  }

  const site = await res.json() as GraphSite;
  return site.id;
}

async function getFileIdInFolder(
  siteId: string,
  driveId: string,
  folderName: string,
  fileName: string,
  accessToken: string
): Promise<string | null> {
  const res = await fetch(
    `${ApiConstants.GRAPH.BASE}/sites/${siteId}/drives/${driveId}/root:/${folderName}/${fileName}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  if (res.status === 404) return null;

  if (!res.ok) {
    throw new Error(`Failed to check file "${fileName}" in folder "${folderName}": ${res.status} ${res.statusText}`);
  }

  const item = await res.json() as GraphDriveItem;
  return item.id;
}

async function getFolderId(
  siteId: string,
  driveId: string,
  folderName: string,
  accessToken: string
): Promise<string> {
  const res = await fetch(
    `${ApiConstants.GRAPH.BASE}/sites/${siteId}/drives/${driveId}/root:/${folderName}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  if (!res.ok) {
    throw new Error(`Failed to get folder "${folderName}": ${res.status} ${res.statusText}`);
  }

  const folder = await res.json() as GraphDriveItem;
  return folder.id;
}

async function moveItemToFolder(
  siteId: string,
  driveId: string,
  itemId: string,
  targetFolderId: string,
  accessToken: string
): Promise<void> {
  const res = await fetch(
    `${ApiConstants.GRAPH.BASE}/sites/${siteId}/drives/${driveId}/items/${itemId}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        parentReference: { id: targetFolderId },
      }),
    }
  );

  if (!res.ok) {
    throw new Error(`Failed to move item "${itemId}" to folder "${targetFolderId}": ${res.status} ${res.statusText}`);
  }
}

export async function checkDuplicate(request: DuplicateCheckRequest): Promise<DuplicateCheckResponse> {
  const { tenantId, siteUrl, documentId, fileName } = request;

  const processedFolderName = process.env[AppConstants.ENV.PROCESSED_FOLDER_NAME] ?? AppConstants.SHAREPOINT.DEFAULT_PROCESSED_FOLDER;
  const archivedFolderName = process.env[AppConstants.ENV.ARCHIVED_FOLDER_NAME] ?? AppConstants.SHAREPOINT.DEFAULT_ARCHIVED_FOLDER;
  const duplicateFolderName = process.env[AppConstants.ENV.DUPLICATE_FOLDER_NAME] ?? AppConstants.SHAREPOINT.DEFAULT_DUPLICATE_FOLDER;

  const accessToken = await getSharePointAccessToken(tenantId);
  const siteId = await getSiteIdWithFallback(siteUrl, accessToken);
  const driveId = await getSharePointDriveId(siteId, accessToken);

  const [processedFileId, archivedFileId] = await Promise.all([
    getFileIdInFolder(siteId, driveId, processedFolderName, fileName, accessToken),
    getFileIdInFolder(siteId, driveId, archivedFolderName, fileName, accessToken),
  ]);

  const isDuplicate = processedFileId !== null || archivedFileId !== null;

  if (!isDuplicate) {
    return {
      documentId,
      fileName,
      isDuplicate: false,
      movedToDuplicate: false,
      checkedAt: new Date().toISOString(),
    };
  }

  const duplicateFolderId = await getFolderId(siteId, driveId, duplicateFolderName, accessToken);
  await moveItemToFolder(siteId, driveId, documentId, duplicateFolderId, accessToken);

  return {
    documentId,
    fileName,
    isDuplicate: true,
    movedToDuplicate: true,
    checkedAt: new Date().toISOString(),
  };
}
