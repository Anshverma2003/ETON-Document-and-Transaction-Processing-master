import { app, HttpRequest, HttpResponseInit } from "@azure/functions";
import { BlobServiceClient } from "@azure/storage-blob";
import { callFileStatusUpdate } from "../utilities/statusUpdateHelper";
import { AppConstants } from "../utilities/appConstants";
import { ApiConstants } from "../utilities/apiConstants";
import { getSharePointAccessToken, getSharePointSiteId, getSharePointDriveId } from "../utilities/sharePointAuthHelper";
import { Logger } from "../utilities/logger";
import { enrichSpan } from "../utilities/telemetry";

interface RenameDocumentRequest {
  tenantId: string;
  documentId: string;
  siteUrl: string;
  documentUrl?: string;
  originalName?: string;
  entityName: string;
  securityName: string;
  documentType: string;
  documentSubType?: string;
  asofDate: string;
}

interface RenameDocumentResponse {
  fileName: string;
}

interface GraphItem {
  id: string;
  webUrl?: string;
}

function buildFileName(
  asofDate: string,
  securityName: string,
  entityName: string,
  documentType: string,
  documentSubType?: string
): string {
  const year = asofDate.slice(0, 4);
  const month = asofDate.slice(4, 6);
  const day = asofDate.slice(6, 8);
  const dateStr = `${year}-${month}-${day}`;

  const parts = [dateStr, securityName, entityName, documentType];
  if (documentSubType) parts.push(documentSubType);

  return parts.join(" - ").replace(/\//g, "_") + ".pdf";
}

async function getFolderId(
  siteId: string,
  driveId: string,
  folderPath: string,
  accessToken: string
): Promise<string> {
  const res = await fetch(
    `${ApiConstants.GRAPH.BASE}/sites/${siteId}/drives/${driveId}/root:/${folderPath}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  if (!res.ok) throw new Error(`Failed to get folder "${folderPath}": ${res.status} ${res.statusText}`);

  const folder = await res.json() as GraphItem;
  return folder.id;
}

async function downloadFileContent(
  siteId: string,
  driveId: string,
  documentId: string,
  accessToken: string
): Promise<Buffer> {
  const res = await fetch(
    `${ApiConstants.GRAPH.BASE}/sites/${siteId}/drives/${driveId}/items/${documentId}/content`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) throw new Error(`Failed to download file from SharePoint: ${res.status} ${res.statusText}`);
  const arrayBuffer = await res.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

async function uploadToAtlas5Blob(
  fileName: string,
  fileContent: Buffer,
  connectionString: string,
  containerName: string
): Promise<void> {
  const blobServiceClient = BlobServiceClient.fromConnectionString(connectionString);
  const blockBlobClient = blobServiceClient.getContainerClient(containerName).getBlockBlobClient(fileName);
  await blockBlobClient.upload(fileContent, fileContent.length, {
    blobHTTPHeaders: { blobContentType: "application/pdf" },
  });
}

async function copyToProcessed(
  siteId: string,
  driveId: string,
  documentId: string,
  processedFolderId: string,
  fileName: string,
  accessToken: string
): Promise<void> {
  const res = await fetch(
    `${ApiConstants.GRAPH.BASE}/sites/${siteId}/drives/${driveId}/items/${documentId}/copy`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        parentReference: { driveId, id: processedFolderId },
        name: fileName,
      }),
    }
  );

  if (res.status !== 202 && res.status !== 201) {
    throw new Error(`Failed to copy file to Processed folder: ${res.status} ${res.statusText}`);
  }
}

async function moveToArchive(
  siteId: string,
  driveId: string,
  documentId: string,
  archiveFolderId: string,
  accessToken: string
): Promise<void> {
  const res = await fetch(
    `${ApiConstants.GRAPH.BASE}/sites/${siteId}/drives/${driveId}/items/${documentId}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        parentReference: { id: archiveFolderId },
      }),
    }
  );

  if (!res.ok) throw new Error(`Failed to move original to Archive: ${res.status} ${res.statusText}`);
}

async function renameDocumentTool(
  request: HttpRequest
): Promise<HttpResponseInit> {
  let body: RenameDocumentRequest;

  try {
    body = (await request.json()) as RenameDocumentRequest;
  } catch {
    Logger.error("renameDocumentTool", new Error("Failed to parse request body"));
    return { status: 400, jsonBody: { error: "Invalid JSON body" } };
  }

  if (
    !body?.tenantId ||
    !body?.documentId ||
    !body?.siteUrl ||
    !body?.entityName ||
    !body?.securityName ||
    !body?.documentType ||
    !body?.asofDate
  ) {
    return {
      status: 400,
      jsonBody: {
        error: "Missing required fields: tenantId, documentId, siteUrl, entityName, securityName, documentType, asofDate",
      },
    };
  }

  enrichSpan("renameDocumentTool", body);

  Logger.info(`renameDocumentTool tenant=${body.tenantId} doc=${body.documentId} type=${body.documentType}`, "renameDocumentTool", { tenantId: body.tenantId, documentId: body.documentId });

  try {
    const fileName = buildFileName(
      body.asofDate,
      body.securityName,
      body.entityName,
      body.documentType,
      body.documentSubType
    );

    Logger.info(`Built file name: ${fileName}`, "renameDocumentTool", { tenantId: body.tenantId, documentId: body.documentId });

    const processedFolderName = process.env[AppConstants.ENV.PROCESSED_FOLDER_NAME] ?? AppConstants.SHAREPOINT.DEFAULT_PROCESSED_FOLDER;
    const archivedFolderName = process.env[AppConstants.ENV.ARCHIVED_FOLDER_NAME] ?? AppConstants.SHAREPOINT.DEFAULT_ARCHIVED_FOLDER;

    const accessToken = await getSharePointAccessToken(body.tenantId);
    const siteId = await getSharePointSiteId(body.siteUrl, accessToken);
    const driveId = await getSharePointDriveId(siteId, accessToken);

    const storageConnectionString = process.env[AppConstants.ENV.AZURE_STORAGE_CONNECTION_STRING];
    const atlas5ContainerName = process.env[AppConstants.ENV.ATLAS5_CONTAINER_NAME];
    const atlas5BlobConfigured = !!(storageConnectionString && atlas5ContainerName);

    const [processedFolderId, archiveFolderId, fileContent] = await Promise.all([
      getFolderId(siteId, driveId, processedFolderName, accessToken),
      getFolderId(siteId, driveId, archivedFolderName, accessToken),
      atlas5BlobConfigured
        ? downloadFileContent(siteId, driveId, body.documentId, accessToken)
        : Promise.resolve(null),
    ]);

    await copyToProcessed(siteId, driveId, body.documentId, processedFolderId, fileName, accessToken);

    if (atlas5BlobConfigured && fileContent) {
      const blobName = `${body.tenantId}/${fileName}`;
      await uploadToAtlas5Blob(blobName, fileContent, storageConnectionString!, atlas5ContainerName!);
    }

    await moveToArchive(siteId, driveId, body.documentId, archiveFolderId, accessToken);

    await callFileStatusUpdate({
      tenantId: body.tenantId,
      documentId: body.documentId,
      siteUrl: body.siteUrl,
      documentUrl: body.documentUrl,
      originalName: body.originalName,
      newName: fileName,
      status: AppConstants.STATUS.FILE_RENAMED,
    });

    return { status: 200, jsonBody: { fileName } as RenameDocumentResponse };
  } catch (error) {
    Logger.error("renameDocumentTool", error, { tenantId: body.tenantId, documentId: body.documentId });

    await callFileStatusUpdate({
      tenantId: body.tenantId,
      documentId: body.documentId,
      siteUrl: body.siteUrl,
      documentUrl: body.documentUrl,
      originalName: body.originalName,
      status: AppConstants.STATUS.FAIL,
      remarks: error instanceof Error ? error.message : String(error),
    });

    return { status: 500, jsonBody: { error: "Internal server error" } };
  }
}

app.http("renameDocument", {
  methods: ["POST"],
  authLevel: "function",
  route: "renameDocument",
  handler: renameDocumentTool,
});
