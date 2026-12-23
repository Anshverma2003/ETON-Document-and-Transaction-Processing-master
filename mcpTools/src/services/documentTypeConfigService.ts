import { BlobServiceClient, ContainerClient } from "@azure/storage-blob";
import { AppConstants } from "../utilities/appConstants";
import type { DocumentSubTypeItem, DocumentTypeWithSubTypes } from "../models/documentTypeModels";

export class DocumentTypeConfigService {
  private containerClient: ContainerClient;

  constructor(connectionString: string, containerName: string) {
    const blobServiceClient = BlobServiceClient.fromConnectionString(connectionString);
    this.containerClient = blobServiceClient.getContainerClient(containerName);
  }

  private async downloadDocTypes(tenantId: string): Promise<any[]> {
    const blobName = `${tenantId}/${AppConstants.BLOB.DOC_TYPES_BLOB_NAME}`;
    const blockBlobClient = this.containerClient.getBlockBlobClient(blobName);

    try {
      const downloadResponse = await blockBlobClient.download(0);
      const downloaded = await this.streamToBuffer(downloadResponse.readableStreamBody!);
      return JSON.parse(downloaded.toString()) as any[];
    } catch (error: any) {
      if (error.statusCode === 404) {
        throw new Error(`Document types configuration not found for tenant: ${tenantId}`);
      }
      throw error;
    }
  }

  async getAllDocumentTypes(tenantId: string): Promise<Array<{ ContentTypeID: number; ContentType: string }>> {
    const documentTypes = await this.downloadDocTypes(tenantId);
    return documentTypes.map(docType => ({
      ContentTypeID: docType.ContentTypeID,
      ContentType: docType.ContentType,
    }));
  }

  async getAllDocumentTypesWithSubTypes(tenantId: string): Promise<DocumentTypeWithSubTypes[]> {
    const documentTypes = await this.downloadDocTypes(tenantId);
    return documentTypes.map(docType => ({
      ContentTypeID: docType.ContentTypeID,
      ContentType: docType.ContentType,
      SubTypes: Array.isArray(docType.SubTypes)
        ? docType.SubTypes.map((st: any) => ({
            SubTypeID: st.SubTypeID,
            SubType: st.SubType,
          }))
        : [],
    }));
  }

  async getSubTypesForDocumentType(tenantId: string, contentTypeId: number): Promise<DocumentSubTypeItem[]> {
    const documentTypes = await this.downloadDocTypes(tenantId);
    const docType = documentTypes.find(dt => dt.ContentTypeID === contentTypeId);

    if (!docType || !Array.isArray(docType.SubTypes)) {
      return [];
    }

    return docType.SubTypes.map((st: any) => ({
      SubTypeID: st.SubTypeID,
      SubType: st.SubType,
    }));
  }

  async getAllSubTypes(tenantId: string): Promise<DocumentSubTypeItem[]> {
    const documentTypes = await this.downloadDocTypes(tenantId);
    return documentTypes
      .filter(docType => Array.isArray(docType.SubTypes))
      .flatMap(docType =>
        docType.SubTypes.map((st: any) => ({
          SubTypeID: st.SubTypeID,
          SubType: st.SubType,
        }))
      );
  }

  async getDocumentTypeFromSubType(tenantId: string, subTypeId: number): Promise<{ ContentTypeID: number; ContentType: string } | null> {
    const documentTypes = await this.downloadDocTypes(tenantId);

    for (const docType of documentTypes) {
      if (!Array.isArray(docType.SubTypes)) continue;

      const found = docType.SubTypes.find(
        (st: any) => st.SubTypeID === subTypeId || st.subTypeId === subTypeId
      );

      if (found) {
        return {
          ContentTypeID: docType.ContentTypeID ?? docType.contentTypeId ?? docType.documentTypeId,
          ContentType: docType.ContentType ?? docType.contentType ?? docType.documentType,
        };
      }
    }

    return null;
  }

  private async streamToBuffer(readableStream: NodeJS.ReadableStream): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      readableStream.on("data", (data) => {
        chunks.push(data instanceof Buffer ? data : Buffer.from(data));
      });
      readableStream.on("end", () => resolve(Buffer.concat(chunks)));
      readableStream.on("error", reject);
    });
  }
}
