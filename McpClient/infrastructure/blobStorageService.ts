import { BlobServiceClient, ContainerClient } from "@azure/storage-blob";
import { Logger } from "../utilities/logger";
import { AppConstants } from "../utilities/appConstants";

export interface StorageConfig {
  connectionString: string;
  containerName: string;
}

export class BlobStorageService {
  private containerClient: ContainerClient;

  constructor(config: StorageConfig) {
    const blobServiceClient = BlobServiceClient.fromConnectionString(config.connectionString);
    this.containerClient = blobServiceClient.getContainerClient(config.containerName);
  }

  /**
   * Store structured JSON output to blob storage
   * Path: {tenantId}/{documentName}.json
   */
  async storeClassificationResult(
    tenantId: string,
    documentName: string,
    data: object
  ): Promise<string> {
    try {
      // Remove file extension if present and add .json
      const baseFileName = documentName.replace(/\.[^/.]+$/, "");
      const blobName = `${tenantId}/${baseFileName}.json`;
      
      const blockBlobClient = this.containerClient.getBlockBlobClient(blobName);
      
      const jsonContent = JSON.stringify(data, null, 2);
      
      await blockBlobClient.upload(jsonContent, Buffer.byteLength(jsonContent), {
        blobHTTPHeaders: {
          blobContentType: AppConstants.HTTP.APPLICATION_JSON,
        },
      });

      Logger.info(`Stored classification result: ${blobName}`, "BlobStorageService");
      return blobName;
    } catch (error) {
      Logger.error(`Failed to store classification result: ${error}`, "BlobStorageService");
      throw error;
    }
  }

  /**
   * Retrieve classification result from blob storage
   */
  async getClassificationResult(tenantId: string, documentName: string): Promise<object | null> {
    try {
      const baseFileName = documentName.replace(/\.[^/.]+$/, "");
      const blobName = `${tenantId}/${baseFileName}.json`;
      
      const blockBlobClient = this.containerClient.getBlockBlobClient(blobName);
      
      const downloadResponse = await blockBlobClient.download(0);
      const downloaded = await this.streamToBuffer(downloadResponse.readableStreamBody!);
      
      return JSON.parse(downloaded.toString());
    } catch (error: any) {
      if (error.statusCode === 404) {
        Logger.warn(`Classification result not found: ${tenantId}/${documentName}`, "BlobStorageService");
        return null;
      }
      Logger.error(`Failed to retrieve classification result: ${error}`, "BlobStorageService");
      throw error;
    }
  }

  /**
   * Fetch a blob as a plain text string.
   * If the blob content is a TypeScript export const wrapper (e.g. `export const X = \`...\`;`),
   * only the template-literal body is returned.
   */
  async getTextBlob(blobName: string): Promise<string> {
    try {
      const blockBlobClient = this.containerClient.getBlockBlobClient(blobName);
      const downloadResponse = await blockBlobClient.download(0);
      const buffer = await this.streamToBuffer(downloadResponse.readableStreamBody!);
      const content = buffer.toString("utf-8");

      // Strip TypeScript export wrapper when present: export const X = `...`;
      const match = content.match(/^export\s+const\s+\w+\s*=\s*`([\s\S]*)`\s*;?\s*$/);
      const text = match ? match[1] : content;

      Logger.info(`Fetched prompt blob: ${blobName}`, "BlobStorageService");
      return text;
    } catch (error) {
      Logger.error(`Failed to fetch prompt blob ${blobName}: ${error}`, "BlobStorageService");
      throw error;
    }
  }

  /**
   * Helper to convert stream to buffer
   */
  private async streamToBuffer(readableStream: NodeJS.ReadableStream): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      readableStream.on("data", (data) => {
        chunks.push(data instanceof Buffer ? data : Buffer.from(data));
      });
      readableStream.on("end", () => {
        resolve(Buffer.concat(chunks));
      });
      readableStream.on("error", reject);
    });
  }
}
