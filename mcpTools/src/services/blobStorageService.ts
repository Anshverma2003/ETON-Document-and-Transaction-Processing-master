import { BlobServiceClient } from "@azure/storage-blob";
import { AppConstants } from "../utilities/appConstants";
import type { TenantPromptRequest, TenantPromptResponse } from "../models/tenantPromptModels";
import type { ValidTagsConfigResponse } from "../models/validTagsModels";
import type { ValidEntityConfig } from "../models/validateEntityModels";
import type { ValidSecurityConfig } from "../models/validateSecurityModels";

async function downloadBlobAsText(
  blobServiceClient: BlobServiceClient,
  containerName: string,
  blobName: string
): Promise<string> {
  const blobClient = blobServiceClient
    .getContainerClient(containerName)
    .getBlobClient(blobName);

  const downloadResponse = await blobClient.download();

  if (!downloadResponse.readableStreamBody) {
    throw new Error(`Blob "${blobName}" returned no readable stream.`);
  }

  const chunks: Buffer[] = [];
  for await (const chunk of downloadResponse.readableStreamBody) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  return Buffer.concat(chunks).toString("utf-8");
}

async function listTenantBlobNames(
  blobServiceClient: BlobServiceClient,
  containerName: string,
  tenantId: string
): Promise<string[]> {
  const containerClient = blobServiceClient.getContainerClient(containerName);
  const prefix = `${tenantId}/`;
  const names: string[] = [];

  for await (const blob of containerClient.listBlobsFlat({ prefix })) {
    if (blob.name.endsWith(AppConstants.BLOB.MD_EXTENSION)) {
      names.push(blob.name);
    }
  }

  return names;
}

function getBlobStorageClient(): BlobServiceClient {
  const connectionString = process.env[AppConstants.ENV.AZURE_STORAGE_CONNECTION_STRING];

  if (!connectionString) {
    throw new Error(
      "Missing blob storage configuration: AZURE_STORAGE_CONNECTION_STRING must be set."
    );
  }

  return BlobServiceClient.fromConnectionString(connectionString);
}

function getTenantConfigContainerName(): string {
  const containerName = process.env[AppConstants.ENV.TENANT_CONFIGS_CONTAINER_NAME];

  if (!containerName) {
    throw new Error(
      "Missing blob storage configuration: TENANT_CONFIGS_CONTAINER_NAME must be set."
    );
  }

  return containerName;
}

export async function getTenantPrompt(
  request: TenantPromptRequest
): Promise<TenantPromptResponse> {
  const containerName = process.env[AppConstants.ENV.CLASSIFICATION_PROMPTS_CONTAINER_NAME];
  const basePromptBlobName = process.env[AppConstants.ENV.BASE_PROMPT_BLOB_NAME];

  if (!containerName || !basePromptBlobName) {
    throw new Error(
      "Missing blob storage configuration: AZURE_STORAGE_CONNECTION_STRING, CLASSIFICATION_PROMPTS_CONTAINER_NAME, and BASE_PROMPT_BLOB_NAME must be set."
    );
  }

  const blobServiceClient = getBlobStorageClient();

  const [basePrompt, tenantBlobNames] = await Promise.all([
    downloadBlobAsText(blobServiceClient, containerName, basePromptBlobName),
    listTenantBlobNames(blobServiceClient, containerName, request.tenantId),
  ]);

  if (tenantBlobNames.length === 0) {
    return {
      tenantId: request.tenantId,
      systemPrompt: basePrompt,
      retrievedAt: new Date().toISOString(),
    };
  }

  const tenantPromptParts = await Promise.all(
    tenantBlobNames.map((name) =>
      downloadBlobAsText(blobServiceClient, containerName, name)
    )
  );

  const systemPrompt = [basePrompt, ...tenantPromptParts].join(AppConstants.BLOB.PROMPT_SEPARATOR);

  return {
    tenantId: request.tenantId,
    systemPrompt,
    retrievedAt: new Date().toISOString(),
  };
}

export async function getValidEntityConfig(tenantId: string): Promise<ValidEntityConfig> {
  const blobServiceClient = getBlobStorageClient();
  const containerName = getTenantConfigContainerName();
  const fileName = process.env[AppConstants.ENV.VALID_ENTITY_BLOB_NAME];

  if (!fileName) {
    throw new Error("Missing blob storage configuration: VALID_ENTITY_BLOB_NAME must be set.");
  }

  const text = await downloadBlobAsText(blobServiceClient, containerName, `${tenantId}/${fileName}`);
  return JSON.parse(text) as ValidEntityConfig;
}

export async function getValidTagsConfig(tenantId: string): Promise<ValidTagsConfigResponse> {
  const blobServiceClient = getBlobStorageClient();
  const containerName = getTenantConfigContainerName();
  const fileName = process.env[AppConstants.ENV.VALID_TAGS_BLOB_NAME];

  if (!fileName) {
    throw new Error("Missing blob storage configuration: VALID_TAGS_BLOB_NAME must be set.");
  }

  const text = await downloadBlobAsText(blobServiceClient, containerName, `${tenantId}/${fileName}`);
  return {
    tenantId,
    fileName,
    content: JSON.parse(text),
    retrievedAt: new Date().toISOString(),
  };
}

export async function getValidSecurityConfig(tenantId: string): Promise<ValidSecurityConfig> {
  const blobServiceClient = getBlobStorageClient();
  const containerName = getTenantConfigContainerName();
  const fileName = process.env[AppConstants.ENV.VALID_SECURITY_BLOB_NAME];

  if (!fileName) {
    throw new Error("Missing blob storage configuration: VALID_SECURITY_BLOB_NAME must be set.");
  }

  const text = await downloadBlobAsText(blobServiceClient, containerName, `${tenantId}/${fileName}`);
  return JSON.parse(text) as ValidSecurityConfig;
}
